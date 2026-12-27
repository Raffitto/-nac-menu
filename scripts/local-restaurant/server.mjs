/**
 * Local restaurant API. The browser never receives the database password.
 * Sessions are in-memory tokens for this process only.
 */
import http from "node:http";
import dns from "node:dns";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

dns.setDefaultResultOrder("ipv4first");
import {
  authenticationOptions,
  registrationOptions,
  verifyAuthentication,
  verifyRegistration,
} from "./passkeys.mjs";
import { GUEST_ORDER_MODE, OWNER_EMAILS, guestMenu, issueGuestToken, readGuestToken } from "./guestAccess.mjs";
import { EGG_PREPARATIONS, splitDraftInstructions, validateOrderLine } from "./orderSelections.mjs";
import { verifySupabaseAccessToken } from "./hostedAuth.mjs";
import { selectStaffGrant } from "./staffGrant.mjs";
import { restaurantPoolConfig } from "./databaseTls.mjs";
import { actionNeedsFullSnapshot, loadSnapshotBundle } from "./snapshotBundle.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPublishedCatalogue } from "../../src/restaurant/catalogue/publishedCatalogue.js";
import { evidenceAccess, filterEvidence, readRestaurantEvidence } from "../../src/restaurant/unification/evidenceFeed.js";
import { ensureKhobarTables } from "./ensureKhobarTables.mjs";
import { khobarOperationalByLabel } from "../../src/restaurant/layouts/khobarFloor.js";
import { canBookParty } from "../../src/restaurant/service/bookingInventory.js";
import { khobarAutomaticStation, khobarPreparationStages, preparationLabel, serviceCourse, stageRoleAllowed } from "../../src/restaurant/service/khobarStationRoute.js";
import { affogatoNeedsRunnerHandoff, affogatoRequiresRunnerHandoff, canAdvanceAffogatoStage, preparationLabelWithHandoff } from "../../src/restaurant/service/affogatoHandoff.js";
import { handoffFromDbRow } from "../../src/restaurant/service/affogatoHandoffStore.js";
import { consumptionEnabled, khobarNacStockPlan } from "../../src/restaurant/inventory/kitchenConsumption.js";
import { planEligibleKitchenConsumption, resolveConsumptionSource } from "../../src/restaurant/inventory/consumptionEligibility.js";
import { coveredBalance, departureDecision } from "../../src/restaurant/service/departure.js";
import { isLoopbackHost, isPrivateLanHost, localDemoAccountByEmail, localDemoSessionAllowed } from "../../src/restaurant/localDemoAccess.js";
import { devFixtureAllowed } from "../../src/restaurant/security/devFixture.js";
import { broadcastServiceHttp, serviceChangePatch } from "../../src/restaurant/devApi/serviceBroadcast.js";
import { grantRoleForService, serviceActionAllowed } from "../../src/restaurant/security/servicePermissions.js";
import { LOCAL_MANAGEMENT_ISSUER, MANAGEMENT_AUDIENCE, signManagementJwt, verifyManagementJwt } from "../../src/restaurant/security/identityBridge.js";
import { serviceGrantIssuer, serviceGrantSecret, verifyServiceGrant } from "../../src/restaurant/security/serviceGrant.js";
import {
  acknowledge,
  changeTask,
  createTask,
  inbox,
  markRead,
  publishFromAction,
  saveSection,
  signal,
} from "./connectedStore.mjs";
import { guestSelf, qrAdmin } from "./guestArrival.mjs";
import {
  evaluateService,
  reassignAlert,
  recordItemTransitions,
  savePolicy,
  serviceHealth,
  servicePerformance,
  sessionTimeline,
} from "./serviceIntelligence.mjs";
import { paymentRejectionAudited, recordedCourse } from "../../src/restaurant/connected/serviceMetrics.js";
import { FEATURE_FLAGS, flagEnabled } from "../../src/restaurant/platform/featureFlags.js";
import { handlePhase2 } from "./phase2.mjs";
import { handlePhase3 } from "./phase3.mjs";
import { handlePhase4 } from "./phase4.mjs";
import { handlePhase5 } from "./phase5.mjs";
import { handleSecurityAction, revokeCurrentDevSession } from "./securityActions.mjs";
import { decideManagementLogin, loginWithServicePin, loginWithDevicePin, registerServiceDevice, enrollServicePin, revokeServiceSession, syncServiceStaff, verifyManagerPin, bindDeviceWithManagerPin } from "./servicePinAuth.mjs";
import { pinLookup, SERVICE_SESSION_MS } from "../../src/restaurant/security/servicePin.js";
import { pinPadHostAllowed } from "../../src/restaurant/stagingMode.js";
import { assertStagingSupabaseUrl } from "../../src/restaurant/security/stagingTarget.js";
import {
  DEV_SESSION_LOOKUP_SQL,
  STAFF_GRANT_LOOKUP_SQL,
  ownerAuthorized,
  passwordLoginLimited,
  publicHealthBody,
} from "../../src/restaurant/security/accessControls.js";
import { apiSecurityHeaders } from "../../src/restaurant/security/apiHeaders.js";
import {
  acknowledgeHandover,
  completeChecklistItem,
  createHandover,
  listChecklists,
  listHandovers,
  monitorControl,
  queuePushAttempt,
  registerPush,
  revokePush,
  saveChecklistTemplate,
  setAutoClean,
  setChecklistActive,
  tickMonitors,
  verifyChecklist,
} from "./serviceAutomation.mjs";

import { RECONSTRUCTED_LIMIT, buildPriceSnapshot, decimalToMinor, sumStoredMinor } from "../../src/restaurant/priceSnapshot.js";
import { percentMinor } from "../../src/restaurant/halala.js";
const khobarOps = khobarOperationalByLabel();

const port = Number(process.env.LOCAL_API_PORT || 4193);
const devPassword = process.env.LOCAL_DEV_PASSWORD || "local-dev";
const dbHost = "127.0.0.1";
const dbPort = Number(process.env.LOCAL_DB_PORT || 54329);
const dbName = process.env.LOCAL_DB_NAME || "nac_reservations_dev";
const adminPool = new pg.Pool({
  host: dbHost,
  port: dbPort,
  database: dbName,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});
let appPool = null;
const sseSubscribers = new Set();
let sseListener = null;
let sseListenerPromise = null;

function sseClientConfig() {
  if (process.env.RESTAURANT_DATABASE_URL) {
    return restaurantPoolConfig(process.env.RESTAURANT_DATABASE_URL, process.env, { session: true }).config;
  }
  return {
    host: dbHost,
    port: dbPort,
    database: dbName,
    user: "nac_restaurant_api",
    password: process.env.LOCAL_API_ROLE_PASSWORD,
  };
}

function dropSseSubscriber(sub) {
  if (!sseSubscribers.delete(sub)) return;
  if (sseSubscribers.size === 0 && sseListener) {
    const idle = sseListener;
    sseListener = null;
    sseListenerPromise = null;
    idle.end().catch(() => {});
  }
}

function broadcastSseNotice(message) {
  let notice = null;
  try {
    notice = JSON.parse(message.payload);
  } catch {
    notice = { id: message.payload, branchId: message.payload };
  }
  const chunk = `id: ${notice.id}\ndata: ${JSON.stringify(notice)}\n\n`;
  for (const sub of [...sseSubscribers]) {
    if (sub.closed || sub.res.writableEnded || sub.res.destroyed) {
      dropSseSubscriber(sub);
      continue;
    }
    if (notice?.branchId !== sub.branchId) continue;
    try {
      sub.res.write(chunk);
    } catch {
      sub.cleanup();
    }
  }
}

async function ensureSseListener() {
  if (sseListener) return sseListener;
  if (sseListenerPromise) return sseListenerPromise;
  sseListenerPromise = (async () => {
    const client = new pg.Client(sseClientConfig());
    const teardown = () => {
      if (sseListener === client) {
        sseListener = null;
        sseListenerPromise = null;
      }
      for (const sub of [...sseSubscribers]) {
        if (sseListener === null) {
          sub.cleanup();
          try {
            if (!sub.res.writableEnded) sub.res.end();
          } catch {}
        }
      }
      client.end().catch(() => {});
    };
    client.on("notification", broadcastSseNotice);
    client.on("error", teardown);
    client.on("end", () => {
      if (sseListener === client) {
        sseListener = null;
        sseListenerPromise = null;
      }
    });
    try {
      await client.connect();
      await client.query("listen restaurant_service");
      if (sseSubscribers.size === 0) {
        await client.end().catch(() => {});
        sseListenerPromise = null;
        return null;
      }
      sseListener = client;
      return client;
    } catch (error) {
      sseListener = null;
      sseListenerPromise = null;
      await client.end().catch(() => {});
      throw error;
    }
  })();
  return sseListenerPromise;
}

export function sseConnectionStats() {
  return {
    subscriberCount: sseSubscribers.size,
    hasListener: Boolean(sseListener),
  };
}
const loginAttempts = new Map();
const SESSION_HOURS = 12;
const usage = {
  since: new Date().toISOString(),
  requests: 0,
  unchanged: 0,
  snapshots: 0,
  errors: 0,
  authFailures: 0,
  durationMs: 0,
};

const menuPath = process.env.RESTAURANT_CATALOGUE_PATH
  || fileURLToPath(new URL("../../src/catalogue/guest-menu-baseline-khobar.json", import.meta.url));
let menu = loadPublishedCatalogue(menuPath);
let menuById = new Map();
let addonById = new Map();
const addonIdsByItem = new Map();
const allergenIdsByItem = new Map();

function bindPublishedCatalogue(next) {
  const sections = new Map((next?.sections || []).map((row) => [row.id, row]));
  const categories = new Map((next?.categories || []).map((row) => [row.id, row]));
  const items = (next?.items || []).filter((row) => {
    const name = String(row.name_en || row.name || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (name !== "2 eggs any style (copy)") return true;
    const section = sections.get(row.section_id);
    const category = section ? categories.get(section.category_id) : null;
    return (category?.slug || "") !== "brunch" && (category?.name_en || "") !== "Brunch";
  });
  menu = { ...next, items };
  menuById = new Map((menu.items || []).map((item) => [String(item.id), item]));
  addonById = new Map((menu.addOns || []).map((addon) => [String(addon.id), addon]));
  addonIdsByItem.clear();
  (menu.itemAddons || []).forEach((link) => {
    const key = String(link.item_id);
    if (!addonIdsByItem.has(key)) addonIdsByItem.set(key, new Set());
    addonIdsByItem.get(key).add(String(link.addon_id));
  });
  const allergenById = new Map((menu.allergens || []).map((row) => [String(row.id), row.name_en || row.name || null]));
  allergenIdsByItem.clear();
  (menu.itemAllergens || []).forEach((link) => {
    const key = String(link.item_id);
    if (!allergenIdsByItem.has(key)) allergenIdsByItem.set(key, []);
    const name = allergenById.get(String(link.allergen_id));
    if (name) allergenIdsByItem.get(key).push(name);
  });
}

function refreshPublishedCatalogue() {
  const next = loadPublishedCatalogue(menuPath);
  if (next !== menu) bindPublishedCatalogue(next);
}

bindPublishedCatalogue(menu);

function menuItem(itemId) {
  refreshPublishedCatalogue();
  return menuById.get(String(itemId)) || null;
}

function routeIdsFor(known) {
  const ids = new Set([known.id, known.cloned_from_id, known.placement_group_id].filter(Boolean).map(String));
  const group = known.placement_group_id ? String(known.placement_group_id) : "";
  if (group) {
    for (const row of menu.items || []) {
      if (String(row.placement_group_id || "") === group) ids.add(String(row.id));
      if (String(row.cloned_from_id || "") === String(known.id)) ids.add(String(row.id));
    }
  }
  return [...ids];
}

function moneyAmount(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const match = String(value ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!match || String(value ?? "").trim() === "") return null;
  return Number(match[1]);
}

function minorUnits(value) {
  return decimalToMinor(value);
}

function lineMinor(name, quantity, modifierIds) {
  refreshPublishedCatalogue();
  const matches = (menu.items || []).filter((row) => (row.name_en || row.name) === name);
  const units = [...new Set(matches.map((row) => minorUnits(row.price)).filter((amount) => amount != null))];
  const unit = units.length === 1 ? units[0] : null;
  let extra = 0;
  for (const id of modifierIds || []) {
    if (EGG_PREPARATIONS.some((option) => option.id === String(id))) continue;
    const amount = minorUnits(addonById.get(String(id))?.price);
    if (amount == null) return null;
    extra += amount;
  }
  if (unit == null || !Number.isInteger(quantity) || quantity < 1) return null;
  return (unit + extra) * quantity;
}

function linePrice(name, quantity, modifierIds) {
  const minor = lineMinor(name, quantity, modifierIds);
  return minor == null ? null : minor / 100;
}

function presentMoney(minor) {
  return Number.isInteger(minor) ? minor / 100 : null;
}

function presentModifiers(item) {
  if (Array.isArray(item.modifier_snapshot)) {
    return item.modifier_snapshot.map((row) => ({
      id: row.id,
      name: row.name,
      price: Number.isInteger(row.unitMinor) ? row.unitMinor / 100 : null,
    }));
  }
  return (Array.isArray(item.modifier_ids) ? item.modifier_ids : []).map((id) => {
    const preparation = EGG_PREPARATIONS.find((option) => option.id === String(id));
    const addon = addonById.get(String(id));
    if (preparation) return { id: preparation.id, name: preparation.name, price: 0 };
    if (!addon || addon.active === false) return null;
    const minor = decimalToMinor(addon.price);
    return { id: addon.id, name: addon.name_en || addon.name, price: presentMoney(minor) };
  }).filter(Boolean);
}

function presentItem(item) {
  const quantity = Number(item.quantity);
  const storedLine = Number.isInteger(item.line_minor) ? item.line_minor : (typeof item.line_minor === "string" && /^-?\d+$/.test(item.line_minor) ? Number(item.line_minor) : null);
  const storedUnit = Number.isInteger(item.unit_minor) ? item.unit_minor : (typeof item.unit_minor === "string" && /^-?\d+$/.test(item.unit_minor) ? Number(item.unit_minor) : null);
  const snapshotted = storedLine != null;
  const reconstructed = snapshotted ? null : lineMinor(item.item_name, quantity, Array.isArray(item.modifier_ids) ? item.modifier_ids : []);
  const line = snapshotted ? storedLine : reconstructed;
  return {
    id: item.id,
    clientKey: item.client_key || null,
    itemId: item.catalogue_item_id || item.id,
    catalogueItemId: item.catalogue_item_id || null,
    name: item.item_name,
    quantity,
    price: presentMoney(line),
    unitPrice: snapshotted ? presentMoney(storedUnit) : null,
    priceMinor: snapshotted ? storedLine : null,
    unitMinor: snapshotted ? storedUnit : null,
    baseUnitMinor: snapshotted ? item.base_unit_minor : null,
    priceProvenance: snapshotted ? "snapshot" : (line == null ? "unavailable" : "reconstructed"),
    priceLimitation: snapshotted ? null : RECONSTRUCTED_LIMIT,
    currency: snapshotted ? item.currency : null,
    taxMinor: snapshotted ? item.tax_minor : null,
    taxNote: "Tax is not recorded on this check.",
    pricedAt: item.priced_at ? new Date(item.priced_at).toISOString() : null,
    status: item.status,
    statusAt: item.status_at ? new Date(item.status_at).toISOString() : null,
    modifiers: presentModifiers(item),
    instructions: item.note,
    course: item.course_source === "recorded" ? item.course : null,
    courseSource: item.course_source || null,
    allergyAlert: item.allergy_alert,
    billId: item.bill_id || null,
    station: item.station_code || null,
    stationName: item.station_name || null,
    routing: snapshotted ? (item.station_code ? "routed" : "unassigned") : "not_recorded",
  };
}

function ticketStatus(rows) {
  if (!rows.length) return "queued";
  if (rows.every((item) => item.status === "served")) return "served";
  if (rows.every((item) => item.status === "ready" || item.status === "served")) return "ready";
  if (rows.some((item) => item.status === "preparing" || item.status === "ready")) return "preparing";
  if (rows.some((item) => item.status === "accepted")) return "accepted";
  return "queued";
}

function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

async function loadGuestAccess(token) {
  const payload = readGuestToken(token);
  const client = await appPool.connect();
  try {
    await client.query("begin");
    const access = (await client.query(
      "select * from restaurant_lookup_guest_access($1)",
      [hashToken(token)],
    )).rows[0];
    if (!access || access.id !== payload.aid) throw new Error("guest_access_invalid");
    if (access.revoked_at) throw new Error("guest_access_revoked");
    if (new Date(access.expires_at).getTime() < Date.now()) throw new Error("guest_access_expired");
    await client.query("select set_config('nac.branch', $1, true)", [access.branch_id]);
    const session = (await client.query(
      "select id, status, table_id from restaurant_sessions where id = $1",
      [access.session_id],
    )).rows[0];
    await client.query("commit");
    if (!session || session.status !== "open" || session.table_id !== access.table_id) throw new Error("session_not_open");
    return access;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

function localDemoBypass() {
  // Launcher-only. A production build, Netlify deploy, or hosted mode cannot enable it.
  return devFixtureAllowed(process.env);
}

function hostedRestaurantPlatform() {
  return Boolean(
    process.env.NETLIFY
    || process.env.AWS_LAMBDA_FUNCTION_NAME
    || process.env.VERCEL
    || process.env.RESTAURANT_AUTH_MODE === "supabase",
  );
}

function browserOrigin(origin) {
  const fallback = "http://127.0.0.1:4196";
  if (!origin) return fallback;
  try {
    const url = new URL(origin);
    const allow = process.env.LOCAL_RESTAURANT_LAN === "1" ? isPrivateLanHost : isLoopbackHost;
    if ((url.protocol === "http:" || url.protocol === "https:") && allow(url.hostname)) return origin;
  } catch {
    return fallback;
  }
  return fallback;
}

function stagingPinRequestAllowed(req) {
  const host = String(req.headers?.host || req.headers?.["x-forwarded-host"] || "").split(",")[0];
  return pinPadHostAllowed(host);
}

function demoSessionRequestAllowed(req) {
  return localDemoSessionAllowed({
    demoEnabled: localDemoBypass(),
    hostedPlatform: hostedRestaurantPlatform(),
    remoteAddress: req.socket?.remoteAddress || "",
    hostHeader: req.headers.host || "",
    origin: req.headers.origin || "",
    lanEnabled: process.env.LOCAL_RESTAURANT_LAN === "1",
  });
}

async function issueStaffSession(email, role, branchId) {
  const rows = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [email, role])).rows;
  const selected = selectStaffGrant(rows, branchId);
  if (!selected.ok) return null;
  const row = { role: selected.role, branch_id: selected.branchId };
  const token = randomBytes(24).toString("hex");
  const normalized = String(email).toLowerCase();
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('nac.branch', $1, true)", [row.branch_id]);
    await client.query(
      `insert into restaurant_dev_sessions (token_hash, email, role, branch_id, expires_at)
       values ($1, $2, $3, $4, now() + interval '12 hours')`,
      [hashToken(token), normalized, row.role, row.branch_id],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  const mapped = await appPool.query(
    "select public.restaurant_branch_tenant($1) as tenant_id",
    [row.branch_id],
  );
  return {
    ok: true,
    token,
    email: normalized,
    role: row.role,
    branchId: row.branch_id,
    tenantId: mapped.rows[0]?.tenant_id || null,
    expiresInHours: SESSION_HOURS,
  };
}

function dropClient(client, error) {
  client.connection?.stream?.destroy();
  client.release(error || new Error("dropped"));
}

async function sendServiceBroadcast(branchId, patch) {
  if (!patch) return -1;
  const url = process.env.RESTAURANT_STAGING_SUPABASE_URL || "";
  const apiKey = process.env.RESTAURANT_STAGING_SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.RESTAURANT_STAGING_SUPABASE_ANON_KEY
    || "";
  return broadcastServiceHttp({ url, apiKey, branchId, patch });
}

async function broadcastServicePatch(branchId, patch) {
  await sendServiceBroadcast(branchId, patch);
}

async function withGuestBranch(branchId, fn) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query(
      `select set_config('nac.branch', $1, true),
              set_config('nac.tenant', coalesce(public.restaurant_branch_tenant($1), ''), true)`,
      [branchId],
    );
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const ownerSettingsCache = new Map();

async function readOwnerSettings(branchId) {
  if (!branchId) return { ok: true, row: null };
  const cached = ownerSettingsCache.get(branchId);
  if (cached && Date.now() - cached.at < 60000) return cached.value;
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('nac.branch', $1, true)", [branchId]);
    const row = (await client.query(
      `select restaurant_pilot_enabled, guest_ordering_enabled, guest_payments_enabled
       from restaurant_owner_settings where branch_id = $1`,
      [branchId],
    )).rows[0] || null;
    await client.query("commit");
    const value = { ok: true, row };
    ownerSettingsCache.set(branchId, { at: Date.now(), value });
    return value;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    return { ok: false, row: null };
  } finally {
    client.release();
  }
}

async function ownerSwitches(branchId) {
  const read = await readOwnerSettings(branchId);
  if (!read.ok) return { ordering: false, payments: false, unreadable: true };
  return {
    ordering: read.row?.guest_ordering_enabled === true,
    payments: read.row?.guest_payments_enabled === true,
  };
}

async function handleGuest(res, pathname, body, req) {
  if (pathname.startsWith("/guest/self/")) {
    if (!localDemoBypass()) {
      send(res, 403, { ok: false, reason: "guest_ordering_disabled", paymentCaptured: false, guestPayments: false });
      return true;
    }
    const result = await guestSelf(pathname, body || {}, {
      pool: appPool,
      withStaff,
      act,
      snapshot,
      menu,
      addonById,
      addonIdsByItem,
      lineMinor,
      remoteAddress: req.socket?.remoteAddress || "",
    });
    send(res, result?.ok === false ? 400 : 200, result);
    return true;
  }
  if (pathname === "/guest/ordering-status") {
    let ordering = false;
    let payments = false;
    try {
      const access = await loadGuestAccess(body.token);
      const flags = await ownerSwitches(access.branch_id);
      ordering = flags.ordering;
      payments = flags.payments;
    } catch {
      ordering = false;
      payments = false;
    }
    send(res, 200, { ok: true, guestOrdering: ordering, guestPayments: payments, paymentCaptured: false });
    return true;
  }
  if (pathname === "/guest/menu") {
    const access = await loadGuestAccess(body.token);
    if (!(await ownerSwitches(access.branch_id)).ordering) throw new Error("guest_ordering_disabled");
    send(res, 200, {
      ok: true,
      mode: GUEST_ORDER_MODE,
      requiredModifiersConfigured: false,
      branchId: access.branch_id,
      tableId: access.table_id,
      expiresAt: access.expires_at,
      items: guestMenu(menu, addonById, addonIdsByItem, allergenIdsByItem),
    });
    return true;
  }
  if (pathname === "/guest/basket") {
    const access = await loadGuestAccess(body.token);
    if (!(await ownerSwitches(access.branch_id)).ordering) throw new Error("guest_ordering_disabled");
    const known = menuItem(body.itemId);
    const name = known?.name_en || known?.name || null;
    if (!known || known.active === false || known.sold_out === true || !name) throw new Error("item_not_in_menu");
    const quantity = Number(body.quantity || 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error("quantity_invalid");
    const modifierIds = Array.isArray(body.modifierIds) ? body.modifierIds.map(String) : [];
    const allowed = addonIdsByItem.get(String(known.id)) || new Set();
    if (modifierIds.some((id) => !allowed.has(id) || !addonById.has(id))) throw new Error("modifier_not_available");
    const price = linePrice(name, quantity, modifierIds);
    if (price == null) throw new Error("price_unconfigured");
    const key = body.clientKey ? String(body.clientKey).slice(0, 80) : "";
    if (key) {
      const existing = (await withGuestBranch(access.branch_id, (client) => client.query(
        "select id from restaurant_guest_baskets where access_id = $1 and client_key = $2",
        [access.id, key],
      ))).rows[0];
      if (existing) {
        send(res, 200, { ok: true, idempotent: true, paymentCaptured: false });
        return true;
      }
    }
    await withGuestBranch(access.branch_id, (client) => client.query(
      `insert into restaurant_guest_baskets (access_id, item_id, item_name, quantity, modifier_ids, note, client_key)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [access.id, known.id, name, quantity, JSON.stringify(modifierIds), body.note ? String(body.note).slice(0, 140) : null, key || null],
    ));
    send(res, 200, { ok: true, status: "draft", paymentCaptured: false });
    return true;
  }
  if (pathname === "/guest/submit") {
    if (GUEST_ORDER_MODE !== "staff_confirmation") throw new Error("guest_order_mode_not_enabled");
    const access = await loadGuestAccess(body.token);
    if (!(await ownerSwitches(access.branch_id)).ordering) throw new Error("guest_ordering_disabled");
    const key = String(body.idempotencyKey || "").slice(0, 80);
    if (!key) throw new Error("idempotency_key_required");
    const submitted = await withGuestBranch(access.branch_id, async (client) => {
      const inserted = await client.query(
        "insert into restaurant_guest_submissions (access_id, idempotency_key) values ($1, $2) on conflict do nothing returning id",
        [access.id, key],
      );
      if (!inserted.rowCount) return { idempotent: true, lines: 0 };
      const updated = await client.query(
        "update restaurant_guest_baskets set status = 'pending_staff' where access_id = $1 and status = 'draft' returning id",
        [access.id],
      );
      return { idempotent: false, lines: updated.rowCount };
    });
    if (submitted.idempotent) {
      send(res, 200, { ok: true, idempotent: true, status: "pending_staff", paymentCaptured: false });
      return true;
    }
    const updated = { rowCount: submitted.lines };
    send(res, 200, { ok: true, status: "pending_staff", lines: updated.rowCount, kitchenSubmitted: false, paymentCaptured: false });
    return true;
  }
  if (pathname === "/guest/plan") {
    const access = await loadGuestAccess(body.token);
    const flags = await ownerSwitches(access.branch_id);
    if (!flags.ordering) throw new Error("guest_ordering_disabled");
    if (!flags.payments) {
      send(res, 200, { ok: false, paymentCaptured: false, reason: "guest_payments_disabled" });
      return true;
    }
    const lines = (await withGuestBranch(access.branch_id, (client) => client.query(
      "select item_name, quantity, modifier_ids from restaurant_guest_baskets where access_id = $1 and status in ('draft', 'pending_staff')",
      [access.id],
    ))).rows;
    const minors = lines.map((line) => lineMinor(line.item_name, line.quantity, line.modifier_ids || []));
    const mine = minors.some((amount) => amount == null) ? null : minors.reduce((sum, amount) => sum + amount, 0) / 100;
    send(res, 200, {
      ok: true,
      mode: body.plan || "mine",
      mine,
      paymentCaptured: false,
      reason: "payment_not_authorized",
    });
    return true;
  }
  return false;
}

function serverLabel(email) {
  const raw = String(email || "").trim();
  if (!raw) return "";
  return raw.replace(/^staging-/i, "").split("-").filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function send(res, status, body) {
  usage.requests += 1;
  usage.durationMs += Math.max(0, Date.now() - (res.started || Date.now()));
  if (status === 401 || status === 403) usage.authFailures += 1;
  else if (status >= 400) usage.errors += 1;
  if (res.usageKind === "unchanged") usage.unchanged += 1;
  if (res.usageKind === "snapshot") usage.snapshots += 1;
  res.writeHead(status, apiSecurityHeaders(res.reqOrigin));
  res.end(JSON.stringify(body));
}

function sqlLiteral(value) {
  return `'${String(value ?? "").replaceAll("'", "''")}'`;
}

async function withStaff(email, branchId, fn, options = {}) {
  const connectStarted = Date.now();
  const client = await appPool.connect();
  const connectMs = Date.now() - connectStarted;
  const setupStarted = Date.now();
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    client.release();
  };
  try {
    const tenantSql = options.tenantId
      ? sqlLiteral(options.tenantId)
      : `coalesce(public.restaurant_branch_tenant(${sqlLiteral(branchId)}), '')`;
    await client.query("begin");
    await client.query(
      `select set_config('request.jwt.claim.email', ${sqlLiteral(email)}, true), set_config('nac.branch', ${sqlLiteral(branchId)}, true), set_config('nac.tenant', ${tenantSql}, true)`,
    );
    const setupMs = Date.now() - setupStarted;
    const queryStarted = Date.now();
    const result = await fn(client);
    const queryMs = Date.now() - queryStarted;
    if (options.notify !== false) {
      const notice = JSON.stringify({
        id: randomBytes(12).toString("hex"),
        branchId,
        revision: result?.revision ?? null,
      });
      await client.query("select pg_notify('restaurant_service', $1)", [notice]);
    }
    const commitStarted = Date.now();
    await client.query("commit");
    const commitMs = Date.now() - commitStarted;
    release();
    let broadcastMs = null;
    if (options.broadcast && result?.patch) {
      broadcastMs = await sendServiceBroadcast(branchId, result.patch);
    }
    if (result && typeof result === "object" && !Array.isArray(result)) {
      result.timing = { connectMs, setupMs, queryMs, commitMs, broadcastMs, dbPort: appPool.options.port };
    }
    return result;
  } catch (error) {
    if (!released) await client.query("rollback").catch(() => {});
    if (!released) dropClient(client, error);
    throw error;
  }
}

function evidenceQuery(url) {
  const names = ["recordKind", "eventType", "businessDate", "from", "to", "cursor", "limit"];
  const query = {};
  for (const name of names) {
    const value = url.searchParams.get(name);
    if (value != null && value !== "") query[name] = value;
  }
  return Object.keys(query).length ? query : null;
}

function lowPar(unit) {
  const normalized = String(unit || "").toLowerCase();
  if (normalized === "g" || normalized === "gm") return "300 g";
  if (normalized === "l") return "1 L";
  if (normalized === "ml") return "1000 ml";
  return "2";
}

function roundedQuantity(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return (Math.round(number * 100) / 100).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function lowOnHand(unit, onHand) {
  if (!Number.isFinite(onHand)) return false;
  const normalized = String(unit || "").toLowerCase();
  if (normalized === "g" || normalized === "gm") return onHand < 300;
  if (normalized === "ml") return onHand < 1000;
  if (normalized === "l") return onHand < 1;
  return onHand < 2;
}

function reasonFrom(error) {
  const constraint = String(error?.constraint || error?.message || "");
  if (error?.code === "23505" && /restaurant_one_(seated_reservation|open_session)_per_table|restaurant_session_tables_pkey/.test(constraint)) {
    return "table_unavailable";
  }
  if (error instanceof ReferenceError || /is not defined/.test(String(error?.message || ""))) {
    return "service_action_failed";
  }
  const message = String(error?.message || "request_failed").split("\n")[0];
  return message.replaceAll(" ", "_");
}

async function snapshot(client, branchId) {
  const loaded = await loadSnapshotBundle(client, branchId);
  const tables = loaded.tables;
  const joined = loaded.joined;
  const guests = loaded.guests;
  const reservations = loaded.reservations;
  const sessions = loaded.sessions;
  const orders = loaded.orders;
  const items = loaded.items;
  const stagesByItem = new Map();
  loaded.stages.forEach((stage) => {
    const list = stagesByItem.get(stage.order_item_id) || [];
    list.push(stage);
    stagesByItem.set(stage.order_item_id, list);
  });
  const handoffsByItem = new Map(loaded.handoffs.map((row) => [row.order_item_id, handoffFromDbRow(row)]));
  const stations = loaded.stations;
  const itemStations = loaded.itemStations;
  const bills = loaded.bills;
  const payments = loaded.payments;
  const shifts = loaded.shifts;
  const drawer = loaded.drawer;
  const incidents = loaded.incidents;
  const taxSetting = loaded.taxSetting;
  const waitlist = loaded.waitlist;
  const layouts = loaded.layouts;
  const drafts = loaded.drafts;
  const adjustments = loaded.adjustments;
  const version = loaded.revision;
  const canContact = loaded.canContact;
  const guestOrdersPending = loaded.guestOrdersPending;

function sessionMinor(sessionId) {
    const orderIds = new Set(orders.filter((row) => row.session_id === sessionId).map((row) => row.id));
    const lines = items.filter((item) => orderIds.has(item.order_id) && item.status !== "cancelled");
    if (!lines.length) return null;
    const priced = lines.map((item) => {
      const storedMinor = Number.isInteger(item.line_minor) ? item.line_minor : (typeof item.line_minor === "string" && /^-?\d+$/.test(item.line_minor) ? Number(item.line_minor) : null);
      if (storedMinor != null) return { lineMinor: storedMinor, provenance: "snapshot" };
      return { lineMinor: lineMinor(item.item_name, Number(item.quantity), item.modifier_ids || []), provenance: "reconstructed" };
    });
    return sumStoredMinor(priced);
  }
  function sessionTotal(sessionId) {
    const priced = sessionMinor(sessionId);
    if (!priced || priced.minor == null) return null;
    return { amount: priced.minor / 100, minor: priced.minor, provenance: priced.provenance };
  }
  function visitTotal(sessionId) {
    const priced = sessionMinor(sessionId);
    if (!priced || priced.minor == null) return null;
    const discounts = adjustments
      .filter((row) => row.session_id === sessionId && row.kind === "discount" && Number.isInteger(row.amount_minor))
      .reduce((sum, row) => sum + row.amount_minor, 0);
    return Math.max(0, priced.minor - discounts) / 100;
  }
  function outstanding(sessionId) {
    const priced = sessionMinor(sessionId);
    const base = priced?.minor;
    if (base == null) return null;
    const discounted = adjustments
      .filter((row) => row.session_id === sessionId && row.kind === "discount" && !row.item_id && Number.isInteger(row.amount_minor))
      .reduce((sum, row) => sum + row.amount_minor, 0);
    const itemDiscounts = adjustments
      .filter((row) => row.session_id === sessionId && row.kind === "discount" && row.item_id && Number.isInteger(row.amount_minor))
      .reduce((sum, row) => sum + row.amount_minor, 0);
    const sessionBillIds = new Set(bills.filter((row) => row.session_id === sessionId).map((row) => row.id));
    const paid = payments
      .filter((row) => sessionBillIds.has(row.bill_id) && Number.isInteger(row.amount_minor))
      .reduce((sum, row) => sum + row.amount_minor, 0);
    return Math.max(0, base - discounted - itemDiscounts - paid) / 100;
  }
  const joinedByTable = new Map(joined.filter((row) => row.relationship === "joined").map((row) => [row.table_id, row.session_id]));
  const primaryBySession = new Map(joined.filter((row) => row.relationship === "primary").map((row) => [row.session_id, row.table_id]));

  function tableStatus(row) {
    if (row.hold === "cleaning" || row.hold === "blocked") return row.hold;
    if (joinedByTable.has(row.id)) return "combined";
    if (row.session_status === "open") return "occupied";
    if (row.reservation_status === "seated") return "assigned";
    if (row.reservation_status === "arrived" || row.reservation_status === "booked") return "reserved";
    return "open";
  }

  const state = {
    developmentDatabase: true,
    guestOrdersPending,
    branchId,
    revision: version,
    floors: [{ id: "indoor", branchId, name: "Indoor" }],
    tables: tables.map((row) => {
      const ops = branchId === "khobar" ? khobarOps.get(String(row.label)) : null;
      const covers = ops?.covers;
      const hasOps = Number.isFinite(covers) && covers >= 1;
      return {
        id: row.id,
        branchId: row.branch_id,
        floorId: ops?.zone || "indoor",
        label: row.label,
        status: tableStatus(row),
        sessionId: row.session_id || joinedByTable.get(row.id) || null,
        active: row.active !== false && !row.removed_at,
        removed: Boolean(row.removed_at),
        minSeats: Number.isInteger(row.min_party_size)
          ? row.min_party_size
          : (Number.isInteger(row.verified_seats) ? 1 : (hasOps ? 1 : null)),
        maxSeats: Number.isInteger(row.verified_seats) ? row.verified_seats : (hasOps ? covers : null),
        seats: Number.isInteger(row.verified_seats) ? row.verified_seats : (hasOps ? covers : null),
        capacity: Number.isInteger(row.verified_seats) ? "verified" : (hasOps ? "operational" : "unverified"),
        combinedWith: joinedByTable.has(row.id) ? primaryBySession.get(joinedByTable.get(row.id)) || null : null,
        hold: row.hold,
      };
    }),
    guests: guests.map((row) => ({
      id: row.id,
      branchId: row.branch_id,
      name: row.name,
      phone: canContact ? row.phone : null,
      allergies: row.allergies,
      dietary: row.dietary || null,
      seating: row.seating_preference || null,
      preferences: canContact ? row.preferences : null,
      notes: canContact ? row.notes : null,
      vip: row.vip === true,
    })),
    reservations: reservations.map((row) => ({
      id: row.id,
      branchId: row.branch_id,
      guestId: row.guest_id,
      partySize: row.party_size,
      date: row.service_date ? String(row.service_date).slice(0, 10) : null,
      time: row.service_time,
      status: row.status === "completed" ? "completed" : row.status,
      tableId: row.table_id,
      source: row.source || null,
      durationMinutes: Number.isInteger(row.duration_minutes) ? row.duration_minutes : null,
      revision: row.revision,
    })),
    sessions: sessions.map((row) => ({
      id: row.id,
      branchId: row.branch_id,
      reservationId: row.reservation_id,
      guestId: row.guest_id,
      tableId: row.table_id,
      status: row.status,
      revision: row.revision,
      seatedAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      server: serverLabel(row.server_email),
      floorId: "indoor",
      combinedTableIds: joined.filter((link) => link.session_id === row.id && link.relationship === "joined").map((link) => link.table_id),
    })),
    orders: orders.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      branchId: row.branch_id,
      status: row.status,
      items: items.filter((item) => item.order_id === row.id).map((item) => {
        const presented = presentItem(item);
        const stages = stagesByItem.get(item.id);
        if (!stages?.length) return presented;
        const handoff = handoffsByItem.get(item.id) || null;
        const mappedStages = stages.map((stage) => ({
          position: stage.position,
          station: stage.station_code,
          task: stage.task,
          status: stage.status,
        }));
        const cancelled = item.status === "cancelled" || mappedStages.some((stage) => stage.status === "cancelled");
        return {
          ...presented,
          preparation: {
            label: cancelled
              ? "Cancelled"
              : (preparationLabelWithHandoff(mappedStages, handoff) || preparationLabel(stages)),
            needsHandoff: cancelled ? false : affogatoNeedsRunnerHandoff(mappedStages, handoff),
            handoffConfirmed: cancelled ? false : handoff?.confirmed === true,
            stages: mappedStages,
          },
        };
      }),
    })),
    tickets: orders.filter((row) => sessions.some((session) => session.id === row.session_id && session.status === "open")).flatMap((row) => {
      const groups = new Map();
      items.filter((item) => item.order_id === row.id && item.status !== "cancelled" && item.station_code).forEach((item) => {
        const list = groups.get(item.station_code) || [];
        list.push(item);
        groups.set(item.station_code, list);
      });
      return [...groups.entries()].map(([code, rows]) => ({
        id: `ticket:${row.id}:${code}`,
        orderId: row.id,
        sessionId: row.session_id,
        status: ticketStatus(rows),
        station: code,
        stationName: rows[0].station_name || code,
      }));
    }),
    bills: bills.map((row) => {
      const part = adjustments.find((entry) => entry.check_bill_id === row.id);
      const partMinor = part && Number.isInteger(part.amount_minor) ? part.amount_minor : null;
      const paidOnBill = payments
        .filter((entry) => entry.bill_id === row.id && Number.isInteger(entry.amount_minor))
        .reduce((sum, entry) => sum + entry.amount_minor, 0);
      const partAmount = partMinor == null ? null : partMinor / 100;
      return {
        id: row.id,
        sessionId: row.session_id,
        branchId: row.branch_id,
        status: row.status,
        total: part ? partAmount : sessionTotal(row.session_id)?.amount ?? null,
        totalMinor: part ? null : sessionTotal(row.session_id)?.minor ?? null,
        amountProvenance: part ? "allocated" : sessionTotal(row.session_id)?.provenance || "unavailable",
        amountLimitation: sessionTotal(row.session_id)?.provenance === "reconstructed" ? RECONSTRUCTED_LIMIT : null,
        taxTreatment: row.tax_treatment || (sessionTotal(row.session_id)?.provenance === "snapshot" ? taxSetting?.treatment || "unconfigured" : "unknown"),
        vatMinor: Number.isInteger(row.vat_minor) ? row.vat_minor : null,
        taxableMinor: Number.isInteger(row.taxable_minor) ? row.taxable_minor : null,
        grossMinor: Number.isInteger(row.gross_minor) ? row.gross_minor : null,
        finalizedAt: row.finalized_at ? new Date(row.finalized_at).toISOString() : null,
        taxSource: row.finalized_at ? "snapshot" : "not_finalized",
        outstanding: partMinor == null ? outstanding(row.session_id) : Math.max(0, partMinor - paidOnBill) / 100,
        paid: false,
        partId: row.id.startsWith(`bill:${row.session_id}:`) && row.id !== `bill:${row.session_id}`
          ? row.id.slice(`bill:${row.session_id}:`.length)
          : null,
      };
    }),
    orderDrafts: drafts.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      itemId: row.item_id,
      name: row.item_name,
      quantity: row.quantity,
      modifierIds: row.modifier_ids || [],
      modifiers: [],
      instructions: row.instructions || "",
      course: row.course || "Mains",
      held: row.held === true,
      seat: Number.isInteger(row.seat_number) ? row.seat_number : null,
      unitPrice: Number.isInteger(row.unit_minor) ? row.unit_minor / 100 : null,
      linePrice: Number.isInteger(row.unit_minor) ? (row.unit_minor * row.quantity) / 100 : null,
      status: "draft",
      clientKey: row.client_key,
    })),
    adjustments: adjustments.map((row) => ({
      id: row.id,
      billId: row.bill_id,
      sessionId: row.session_id,
      kind: row.kind,
      itemId: row.item_id,
      basis: row.basis,
      amount: Number.isInteger(row.amount_minor) ? row.amount_minor / 100 : null,
      checkBillId: row.check_bill_id,
      reason: row.reason,
      actorEmail: row.actor_email,
      createdAt: row.createdAt || row.created_at || null,
      paymentCaptured: false,
    })),
    payments: payments.map((row) => ({
      id: row.id,
      billId: row.bill_id,
      method: "simulated",
      tender: row.method === "other" ? "transfer" : row.method,
      amount: row.amount_minor / 100,
      amountMinor: row.amount_minor,
      testMode: true,
      recordedAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      actorEmail: row.actor_email,
    })),
    shifts,
    drawer,
    incidents,
    taxSetting,
    visits: sessions.filter((row) => row.status === "closed" && row.guest_id).map((row) => ({
      id: `visit:${row.id}`,
      sessionId: row.id,
      branchId: row.branch_id,
      guestId: row.guest_id,
      tableId: row.table_id,
      status: "completed",
      paymentCaptured: false,
      total: visitTotal(row.id),
    })),
    waitlist: waitlist.map((row) => ({
      id: row.id,
      name: row.name,
      partySize: row.party_size,
      status: row.status,
      estimateNote: row.estimate_note,
      priority: Number.isInteger(row.priority) ? row.priority : null,
    })),
    layouts,
    stations: stations.map((row) => ({ id: row.id, code: row.code, name: row.name, active: row.active === true })),
    itemStations: itemStations.map((row) => ({
      catalogueItemId: row.catalogue_item_id,
      stationId: row.station_id,
      stationCode: row.code,
      stationName: row.name,
    })),
  };
  return { ok: true, state, revision: version, writes: 0 };
}

async function automaticStation(client, branchId, known) {
  if (branchId !== "khobar") return null;
  const section = (menu.sections || []).find((row) => String(row.id) === String(known.section_id));
  const code = khobarAutomaticStation({
    id: known.id,
    sku: known.sku || "",
    name: known.name_en || known.name,
    section: section?.name_en || "",
  });
  if (!code) return null;
  const found = (await client.query(
    `select id from restaurant_stations where branch_id = $1 and code = $2 and active is not false limit 1`,
    [branchId, code],
  )).rows[0];
  return found || null;
}

async function ensurePreparationStages(client, branchId, orderId, clientKey, known) {
  const stages = khobarPreparationStages({ id: known.id, sku: known.sku || "", name: known.name_en || known.name });
  if (!stages || branchId !== "khobar") return;
  const item = (await client.query(
    "select id from restaurant_order_items where order_id = $1 and client_key = $2 and branch_id = $3",
    [orderId, clientKey, branchId],
  )).rows[0];
  if (!item) return;
  await client.query(
    "select restaurant_init_preparation_stages($1, $2::jsonb)",
    [item.id, JSON.stringify(stages)],
  );
}

async function relationExists(client, tableName) {
  const row = (await client.query("select to_regclass($1) as rel", [`public.${tableName}`])).rows[0];
  return Boolean(row?.rel);
}

async function loadAffogatoHandoff(client, itemId, branchId) {
  if (!(await relationExists(client, "restaurant_affogato_handoffs"))) return null;
  const row = (await client.query(
    `select order_item_id, confirmed, confirmed_by_role, confirmed_at, event
     from restaurant_affogato_handoffs where order_item_id = $1 and branch_id = $2`,
    [itemId, branchId],
  )).rows[0];
  return handoffFromDbRow(row);
}

const ITEM_STATUS_RANK = Object.freeze({
  queued: 1,
  accepted: 2,
  preparing: 3,
  ready: 4,
  served: 5,
});

function evaluateItemTransition(row, targetStatus) {
  if (!row || row.status === "cancelled") return { state: "ignored" };
  if (targetStatus === "cancelled") {
    return row.finalized_at ? { state: "blocked_finalized" } : { state: "eligible" };
  }
  if (row.has_open_stage) return { state: "blocked_open_stage" };
  if (row.finalized_at) return { state: "blocked_finalized" };
  if (targetStatus !== "served" && (row.collected_at || row.delivered_at)) {
    return { state: "blocked_transition" };
  }
  if (targetStatus === "served") {
    if (row.delivered_at) return { state: "blocked_transition" };
    if (row.collected_at && row.status !== "ready") return { state: "blocked_transition" };
  }
  const currentRank = ITEM_STATUS_RANK[row.status] || 0;
  const targetRank = ITEM_STATUS_RANK[targetStatus] || 0;
  if (!currentRank || !targetRank || currentRank > targetRank) {
    return { state: "blocked_transition" };
  }
  if (currentRank === targetRank) {
    return { state: "already_at_target" };
  }
  return { state: "eligible" };
}

async function advancePreparationStage(client, { itemId, status, role, branchId }) {
  const stages = (await client.query(
    "select station_code, status from restaurant_preparation_stages where order_item_id = $1 and branch_id = $2 order by position",
    [itemId, branchId],
  )).rows;
  if (!stages.length) return { handled: false };
  const itemRow = (await client.query(
    `select i.status, i.collected_at, i.delivered_at, b.finalized_at, s.status as session_status
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     join restaurant_sessions s on s.id = o.session_id
     left join restaurant_bills b on b.id = i.bill_id
     where i.id = $1 and i.branch_id = $2`,
    [itemId, branchId],
  )).rows[0];
  if (!itemRow || itemRow.status === "cancelled") throw new Error("item_not_found");
  if (itemRow.session_status !== "open") throw new Error("session_not_open");
  if (itemRow.finalized_at) throw new Error("bill_finalized");
  if (status === "cancelled") {
    await client.query("select restaurant_cancel_preparation($1)", [itemId]);
    return { handled: false };
  }
  if (stages.some((stage) => stage.status === "cancelled")) throw new Error("item_not_found");
  const current = stages.find((stage) => stage.status !== "complete" && stage.status !== "cancelled");
  if (!current) return { handled: false };
  if (itemRow.collected_at || itemRow.delivered_at || itemRow.status === "ready" || itemRow.status === "served") {
    throw new Error("transition_not_allowed");
  }
  if (!stageRoleAllowed(role, current.station_code)) throw new Error("role_forbidden");
  if (status === "served" || status === "accepted") throw new Error("preparation_incomplete");
  if (status !== "preparing" && status !== "ready") throw new Error("status_invalid");
  const handoff = await loadAffogatoHandoff(client, itemId, branchId);
  const gate = canAdvanceAffogatoStage({
    stages: stages.map((stage) => ({ station: stage.station_code, status: stage.status })),
    nextStation: current.station_code,
    role,
    handoffConfirmed: handoff?.confirmed === true,
  });
  if (!gate.ok) throw new Error(gate.reason);
  const label = (await client.query(
    "select restaurant_advance_preparation($1, $2) as label",
    [itemId, status],
  )).rows[0]?.label;
  return {
    handled: true,
    label: preparationLabelWithHandoff(
      stages.map((stage) => ({ station: stage.station_code, status: stage.status })),
      handoff,
    ) || label,
  };
}

async function submitPricedItem(client, { orderId, known, quantity, checked, note, allergy, clientKey, branchId, course }) {
  if (!clientKey) throw new Error("client_key_required");
  const existing = (await client.query(
    `select station_code, station_name, line_minor from restaurant_order_items where order_id = $1 and client_key = $2`,
    [orderId, clientKey],
  )).rows[0];
  if (existing) {
    await ensurePreparationStages(client, branchId, orderId, clientKey, known);
    return {
      ok: true,
      idempotent: true,
      routed: Boolean(existing.station_code),
      stationCode: existing.station_code,
      stationName: existing.station_name,
      lineMinor: existing.line_minor,
      reason: existing.station_code ? null : "station_not_configured",
    };
  }
  const modifiers = [];
  if (checked.preparation) modifiers.push({ id: checked.preparation.id, name: checked.preparation.name, price: 0 });
  for (const id of checked.modifierIds) {
    const addon = addonById.get(String(id));
    if (!addon) throw new Error("modifier_not_available");
    modifiers.push({ id: addon.id, name: addon.name_en || addon.name, price: addon.price });
  }
  const priced = buildPriceSnapshot({ item: known, quantity, modifiers });
  if (!priced) throw new Error("price_unavailable");
  const routeIds = routeIdsFor(known);
  const station = (await client.query(
    `select s.id
     from restaurant_item_stations a
     join restaurant_stations s on s.id = a.station_id
     where a.branch_id = $1 and a.catalogue_item_id = any($2::text[]) and s.active = true
     limit 1`,
    [branchId, routeIds],
  )).rows[0] || await automaticStation(client, branchId, known);
  const inserted = (await client.query(
    `select station_code, station_name, line_minor from restaurant_submit_priced_item(
      $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14
    )`,
    [
      orderId,
      priced.catalogueItemId,
      priced.name,
      priced.quantity,
      note,
      allergy,
      clientKey,
      priced.baseUnitMinor,
      JSON.stringify(priced.modifiers),
      priced.unitMinor,
      priced.lineMinor,
      priced.currency,
      priced.taxMinor,
      station?.id || null,
    ],
  )).rows[0];
  const storedCourse = recordedCourse(course);
  const categoryName = typeof known.category_name === "string" && known.category_name.trim()
    ? known.category_name.trim().slice(0, 80)
    : null;
  await client.query("savepoint item_channel");
  try {
    await client.query(
      `update restaurant_order_items
       set channel_name = coalesce(channel_name, 'waiter_pos'),
           category_name = coalesce(category_name, $3),
           course = case when $4::text is not null and course_source is null then $4 else course end,
           course_source = case when $4::text is not null and course_source is null then 'recorded' else course_source end
       where order_id = $1 and client_key = $2`,
      [orderId, clientKey, categoryName, storedCourse],
    );
    await client.query("release savepoint item_channel");
  } catch (error) {
    await client.query("rollback to savepoint item_channel");
    if (error?.code !== "42501") throw error;
  }
  await ensurePreparationStages(client, branchId, orderId, clientKey, known);
  return {
    ok: true,
    idempotent: false,
    routed: Boolean(inserted.station_code),
    stationCode: inserted.station_code,
    stationName: inserted.station_name,
    lineMinor: inserted.line_minor,
    reason: inserted.station_code ? null : "station_not_configured",
  };
}

async function loadApprovedPreparations(client, branchId, recipe, book, seen) {
  if (!recipe?.versionId || seen.has(recipe.versionId)) return;
  seen.add(recipe.versionId);
  for (const prep of recipe.preparations || []) {
    if (!prep.recipeVersionId || book[prep.recipeVersionId]) continue;
    const child = (await client.query(
      `select document from restaurant_recipe_snapshots
       where branch_id = $1 and version_id = $2 and approved = true
       limit 1`,
      [branchId, prep.recipeVersionId],
    )).rows[0]?.document;
    if (!child) continue;
    book[prep.recipeVersionId] = child;
    await loadApprovedPreparations(client, branchId, child, book, seen);
  }
}

async function postKitchenConsumption(client, itemId, status, branchId) {
  if (!consumptionEnabled()) return { post: false, reason: "consumption_disabled" };
  const fire = status === "accepted" || status === "preparing" || status === "ready" || status === "cancelled";
  if (!fire) return { post: false, reason: "trigger_not_reached" };
  await client.query("select set_config('nac.consumption', 'staging', true)");
  let recipe = null;
  let priorKeys = [];
  try {
    const item = (await client.query(
      "select id, catalogue_item_id, quantity, modifier_ids from restaurant_order_items where id = $1 and branch_id = $2",
      [itemId, branchId],
    )).rows[0];
    if (!item) return { post: false, reason: "item_not_found" };
    const snap = (await client.query(
      `select document from restaurant_recipe_snapshots
       where branch_id = $1 and catalogue_item_id = $2 and approved = true
       order by version_id desc limit 1`,
      [branchId, item.catalogue_item_id],
    )).rows[0];
    recipe = snap?.document || null;
    const recipeBook = {};
    await loadApprovedPreparations(client, branchId, recipe, recipeBook, new Set());
    priorKeys = (await client.query(
      "select distinct idempotency_key from restaurant_consumption_movements where order_item_id = $1 and branch_id = $2",
      [itemId, branchId],
    )).rows.map((row) => row.idempotency_key);
    const stageRows = (await client.query(
      `select station_code as station, status from restaurant_preparation_stages
       where order_item_id = $1 and branch_id = $2 order by position`,
      [itemId, branchId],
    )).rows;
    const handoff = await loadAffogatoHandoff(client, itemId, branchId);
    const handoffRequired = affogatoRequiresRunnerHandoff(stageRows);
    const plan = planEligibleKitchenConsumption({
      source: resolveConsumptionSource(recipe),
      item: {
        id: item.id,
        catalogueItemId: item.catalogue_item_id,
        quantity: item.quantity,
        modifierIds: Array.isArray(item.modifier_ids) ? item.modifier_ids : [],
      },
      recipe,
      recipeBook,
      priorKeys,
      triggerStatus: status,
      handoffRequired,
      handoffConfirmed: handoff?.confirmed === true,
      stageRecipeSplit: handoffRequired ? false : true,
    });
    const nacPlan = khobarNacStockPlan(plan, { branchId, recipe });
    if (!nacPlan.post) return nacPlan;
    const posted = await client.query(
      "select ingredient_id, quantity, kind from restaurant_post_consumption($1, $2, $3, $4, $5, $6::jsonb)",
      [item.id, recipe.versionId, nacPlan.kind, nacPlan.reason, nacPlan.idempotencyKey, JSON.stringify(nacPlan.movements)],
    );
    return { ...nacPlan, posted: posted.rowCount };
  } catch (error) {
    if (error?.code === "42P01" || error?.code === "42883") return { post: false, reason: "consumption_disabled" };
    throw error;
  }
}

const MANAGEMENT_REASON = new Set(["setOwnerControls", "setRestaurantPilot", "resetDemo", "saveLayout"]);
const PRIVILEGED_WRITES = new Set([
  ...MANAGEMENT_REASON,
  "discountBill",
  "voidItem",
  "approveDiscount",
  "cancelOrder",
  "complimentaryItem",
]);

async function stationActorRole(client, branchId, fallback) {
  await client.query("savepoint station_actor");
  try {
    const looked = await client.query(
      "select public.restaurant_station_actor_role($1) as role",
      [branchId],
    );
    await client.query("release savepoint station_actor");
    return looked.rows[0]?.role || fallback;
  } catch (error) {
    await client.query("rollback to savepoint station_actor");
    if (error?.code !== "42883") throw error;
    return fallback;
  }
}

async function billSlice(client, sessionId) {
  if (!sessionId) return [];
  const bill = (await client.query(
    `select id, session_id, branch_id, status, finalized_at
     from restaurant_bills
     where session_id = $1
     order by case when finalized_at is null then 0 else 1 end, created_at desc
     limit 1`,
    [sessionId],
  )).rows[0];
  if (!bill) return [];
  const lines = (await client.query(
    `select i.line_minor
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     where o.session_id = $1 and i.status <> 'cancelled'`,
    [sessionId],
  )).rows;
  const minors = lines.map((line) => (
    Number.isInteger(line.line_minor)
      ? line.line_minor
      : (/^\d+$/.test(String(line.line_minor ?? "")) ? Number(line.line_minor) : null)
  ));
  const known = lines.length === 0 || minors.every((minor) => Number.isInteger(minor));
  const totalMinor = known ? minors.reduce((sum, minor) => sum + minor, 0) : null;
  const discountMinor = (await client.query(
    "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_adjustments where bill_id = $1 and kind = 'discount'",
    [bill.id],
  )).rows[0].minor;
  const paidMinor = (await client.query(
    "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_payments where bill_id = $1",
    [bill.id],
  )).rows[0].minor;
  const outstandingMinor = totalMinor == null ? null : Math.max(0, totalMinor - discountMinor - paidMinor);
  return [{
    id: bill.id,
    sessionId: bill.session_id,
    branchId: bill.branch_id,
    status: bill.status,
    total: totalMinor == null ? null : totalMinor / 100,
    totalMinor,
    outstanding: outstandingMinor == null ? null : outstandingMinor / 100,
    amountProvenance: known ? "snapshot" : "unavailable",
    finalizedAt: bill.finalized_at ? new Date(bill.finalized_at).toISOString() : null,
    paid: bill.status === "paid",
  }];
}

async function act(client, email, action, payload, branchId, role, session = null) {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    delete payload.managerPin;
    delete payload.deviceSecret;
  }
  const needsManagerPin = action === "voidItem" || action === "discountBill" || action === "recordRefund";
  const actorIsManager = session?.role === "manager" || session?.role === "administrator" || role === "manager" || role === "administrator";
  if (needsManagerPin && !actorIsManager && !session?.managerApproved) throw new Error("manager_pin_required");
  const isPrivilegedAction = PRIVILEGED_WRITES.has(action)
    || (action === "setItemStatus" && Array.isArray(payload) && payload[1] === "cancelled")
    || (action === "setKitchenStatus" && Array.isArray(payload) && payload[1] === "cancelled");
  let grant;
  if (session?.audience === "service") {
    const managerStepUp = needsManagerPin && (actorIsManager || session?.managerApproved);
    if (isPrivilegedAction && !managerStepUp) {
      throw new Error("management_session_required");
    }
    if (!serviceActionAllowed(session.role, action) && !session?.managerApproved) throw new Error(MANAGEMENT_REASON.has(action) ? "management_session_required" : "role_forbidden");
    email = session.email;
    role = grantRoleForService(session.role);
    if (!email || !role) throw new Error("role_forbidden");
    const pinFresh = Number.isFinite(session.pinCheckedAt) && Date.now() - session.pinCheckedAt < 120000;
    if (!pinFresh) {
      const pin = (await client.query(
        "select role, locked_until from restaurant_service_pins where employee_id = $1 and branch_id = $2 and revoked_at is null",
        [email, branchId],
      )).rows[0];
      if (!pin) throw new Error("pin_revoked");
      if (pin.role !== session.role) throw new Error("role_forbidden");
      if (pin.locked_until && new Date(pin.locked_until).getTime() > Date.now()) throw new Error("pin_locked");
      session.pinCheckedAt = Date.now();
    }
    grant = { branch_id: branchId, role };
  } else {
    if (isPrivilegedAction && (session?.audience !== "management" || session?.mfaVerified !== true)) {
      throw new Error(session?.audience === "management" ? "mfa_required" : "management_session_required");
    }
    const rows = (await client.query(
      `select role, branch_id from restaurant_staff_grants
       where lower(email) = lower($1) and branch_id <> '*'
         and ($2::text is null or lower(branch_id) = lower($2))
         and ($3::text is null or role = $3)
         and revoked_at is null`,
      [email, branchId || null, role || null],
    )).rows;
    const branches = [...new Set(rows.map((row) => row.branch_id))];
    if (branches.length !== 1) throw new Error("branch_forbidden");
    const matches = rows.filter((row) => row.branch_id === branches[0]);
    if (!role && matches.length !== 1) throw new Error("branch_forbidden");
    grant = role ? matches.find((row) => row.role === role) : matches[0];
    if (!grant) throw new Error("branch_forbidden");
  }
  if (action === "reserve") {
    const body = payload || {};
    const phone = body.phone ? String(body.phone).trim() : "";
    const floor = (await client.query(
      `select t.id, t.label, t.active, t.removed_at, t.verified_seats,
              s.status as session_status, r.status as reservation_status
       from restaurant_tables t
       left join restaurant_sessions s on s.table_id = t.id and s.status = 'open'
       left join restaurant_reservations r on r.table_id = t.id and r.status in ('booked', 'arrived')
       where t.branch_id = $1`,
      [grant.branch_id],
    )).rows;
    const held = (await client.query(
      `select id, party_size, status, table_id, service_date::text as service_date
       from restaurant_reservations
       where branch_id = $1 and status in ('booked', 'arrived', 'seated')`,
      [grant.branch_id],
    )).rows;
    const bookable = canBookParty({
      tables: floor.map((row) => {
        const ops = grant.branch_id === "khobar" ? khobarOps.get(String(row.label)) : null;
        const covers = ops?.covers;
        const hasOps = Number.isFinite(covers) && covers >= 1;
        return {
          id: row.id,
          active: row.active !== false && !row.removed_at,
          removed: Boolean(row.removed_at),
          status: row.session_status === "open" ? "occupied" : (row.reservation_status ? "assigned" : "open"),
          maxSeats: Number.isInteger(row.verified_seats) ? row.verified_seats : (hasOps ? covers : null),
          capacity: Number.isInteger(row.verified_seats) ? "verified" : (hasOps ? "operational" : "unverified"),
        };
      }),
      reservations: held.map((row) => ({
        id: row.id,
        status: row.status,
        partySize: row.party_size,
        tableId: row.table_id,
        date: row.service_date ? String(row.service_date).slice(0, 10) : null,
      })),
      partySize: Number(body.partySize || 2),
      date: body.date || null,
    });
    if (!bookable.ok) throw new Error(bookable.reason || "slot_full");
    const matched = phone
      ? (await client.query(
        "select * from restaurant_guests where branch_id = $1 and phone = $2 order by created_at limit 1",
        [grant.branch_id, phone],
      )).rows[0]
      : null;
    const guest = matched || (await client.query(
      "select * from restaurant_create_guest($1, $2, $3)",
      [grant.branch_id, body.guestName, phone || null],
    )).rows[0];
    const waiting = (await client.query(
      `select id from restaurant_reservations
       where guest_id = $1 and branch_id = $2 and status in ('booked', 'arrived')
         and table_id is null and party_size = $3
         and service_date is not distinct from $4::date
       order by created_at desc limit 1`,
      [guest.id, grant.branch_id, Number(body.partySize || 2), body.date || null],
    )).rows[0];
    if (waiting) {
      return {
        ok: true,
        reused: true,
        guest: { id: guest.id, name: guest.name },
        reservation: { id: waiting.id },
        inventory: bookable.inventory,
      };
    }
    const reservation = (await client.query(
      "select * from restaurant_create_reservation($1, $2, $3, $4)",
      [guest.id, Number(body.partySize || 2), body.date || null, body.time || null],
    )).rows[0];
    const source = body.source === "walk-in" ? "walk-in" : "booking";
    await client.query(
      "update restaurant_reservations set source = $2 where id = $1 and branch_id = $3",
      [reservation.id, source, grant.branch_id],
    );
    return {
      ok: true,
      guest: { id: guest.id, name: guest.name },
      reservation: { id: reservation.id },
      inventory: bookable.inventory,
    };
  }
  if (action === "markArrived") {
    const id = Array.isArray(payload) ? payload[0] : payload;
    const revision = (await client.query("select revision from restaurant_reservations where id = $1", [id])).rows[0]?.revision;
    await client.query("select restaurant_mark_arrived($1, $2)", [id, revision]);
    return { ok: true };
  }
  if (action === "assignTable") {
    const [reservationId, tableId] = payload;
    const revision = (await client.query("select revision from restaurant_reservations where id = $1", [reservationId])).rows[0]?.revision;
    await client.query("select restaurant_assign_table($1, $2, $3)", [reservationId, tableId, revision]);
    return { ok: true };
  }
  if (action === "seatParty") {
    const reservationId = Array.isArray(payload) ? payload[0] : payload?.reservationId;
    const primaryTableId = Array.isArray(payload) ? payload[1] : payload?.primaryTableId;
    const extraTableIds = Array.isArray(payload) ? (payload[2] || []) : (payload?.extraTableIds || []);
    const current = (await client.query(
      "select revision, table_id, status from restaurant_reservations where id = $1",
      [reservationId],
    )).rows[0];
    if (!current) throw new Error("reservation_not_found");
    if (!["booked", "arrived"].includes(current.status)) throw new Error("reservation_not_waiting");
    let revision = current.revision;
    if (current.table_id !== primaryTableId) {
      await client.query("select restaurant_assign_table($1, $2, $3)", [reservationId, primaryTableId, revision]);
      revision += 1;
    }
    const seated = (await client.query(
      "select * from restaurant_mark_seated($1, $2)",
      [reservationId, revision],
    )).rows[0];
    const sessionId = `session-${seated.id}`;
    await client.query("select restaurant_open_session($1, $2, $3)", [sessionId, seated.id, seated.revision]);
    const orderId = `order-${seated.id}`;
    await client.query("select restaurant_add_order($1, $2)", [orderId, sessionId]);
    let sessionRevision = (await client.query("select revision from restaurant_sessions where id = $1", [sessionId])).rows[0]?.revision;
    for (const tableId of [...new Set(extraTableIds || [])].filter((id) => id && id !== primaryTableId)) {
      await client.query("select restaurant_join_tables($1, $2, $3)", [sessionId, tableId, sessionRevision]);
      sessionRevision += 1;
    }
    return {
      ok: true,
      sessionId,
      orderId,
      patch: {
        tables: [{ id: primaryTableId, status: "occupied", sessionId }],
        sessions: [{ id: sessionId, tableId: primaryTableId, reservationId, status: "open" }],
        reservations: [{ id: reservationId, tableId: primaryTableId, status: "seated" }],
      },
    };
  }
  if (action === "openSession") {
    const tableId = Array.isArray(payload) ? payload[0] : payload;
    const reservation = (await client.query(
      `select id, revision from restaurant_reservations where table_id = $1 and status = 'seated' limit 1`,
      [tableId],
    )).rows[0];
    if (!reservation) throw new Error("reservation_not_seated");
    const sessionId = `session-${reservation.id}`;
    await client.query("select restaurant_open_session($1, $2, $3)", [sessionId, reservation.id, reservation.revision]);
    const orderId = `order-${reservation.id}`;
    await client.query("select restaurant_add_order($1, $2)", [orderId, sessionId]);
    return { ok: true };
  }
  if (action === "openWalkIn") {
    const tableId = payload?.tableId;
    const partySize = Number(payload?.partySize);
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > 12) throw new Error("party_size_required");
    const seat = (await client.query(
      `select t.id, t.label, t.active, t.removed_at, t.hold, t.verified_seats, open.id as open_id
       from restaurant_tables t
       left join lateral (
         select id from restaurant_sessions
         where table_id = t.id and branch_id = t.branch_id and status = 'open'
         limit 1
       ) open on true
       where t.id = $1 and t.branch_id = $2`,
      [tableId, grant.branch_id],
    )).rows[0];
    if (!seat || seat.active === false || seat.removed_at) throw new Error("table_inactive");
    if (seat.hold) throw new Error("table_unavailable");
    if (seat.open_id) {
      return {
        ok: true,
        sessionId: seat.open_id,
        alreadyOpen: true,
        patch: {
          tables: [{ id: tableId, status: "occupied", sessionId: seat.open_id, label: seat.label }],
          sessions: [{ id: seat.open_id, tableId, status: "open" }],
        },
      };
    }
    const verified = Number(seat.verified_seats);
    const ops = grant.branch_id === "khobar" ? khobarOps.get(String(seat.label)) : null;
    const seats = Number.isInteger(verified) ? verified : (Number.isFinite(ops?.covers) && ops.covers >= 1 ? ops.covers : null);
    if (seats != null && partySize > seats) throw new Error("party_too_large");
    const seated = (await client.query(
      `select s.id, g.id as guest_id
       from restaurant_create_guest($1, 'Walk-in', null) g
       cross join lateral restaurant_create_reservation(g.id, $2, (now() at time zone 'Asia/Riyadh')::date, null) r
       cross join lateral restaurant_assign_table(r.id, $3, r.revision) a
       cross join lateral restaurant_mark_seated(a.id, a.revision) s
       cross join lateral restaurant_open_session('session-' || s.id, s.id, s.revision) opened
       cross join lateral restaurant_add_order('order-' || s.id, 'session-' || s.id) ordered`,
      [grant.branch_id, partySize, tableId],
    )).rows[0];
    if (!seated?.id) throw new Error("walk_in_not_seated");
    await client.query(
      "update restaurant_reservations set source = 'walk-in' where id = $1 and branch_id = $2",
      [seated.id, grant.branch_id],
    );
    const sessionId = `session-${seated.id}`;
    return {
      ok: true,
      sessionId,
      patch: {
        tables: [{ id: tableId, status: "occupied", sessionId, label: seat.label }],
        guests: [{ id: seated.guest_id, name: "Walk-in" }],
        reservations: [{ id: seated.id, guestId: seated.guest_id, tableId, source: "walk-in", status: "seated", partySize }],
        sessions: [{ id: sessionId, tableId, reservationId: seated.id, guestId: seated.guest_id, status: "open", server: serverLabel(email) }],
      },
    };
  }
  if (action === "createStation") {
    const row = (await client.query(
      "select id, code, name from restaurant_create_station($1, $2, $3)",
      [grant.branch_id, payload?.code, payload?.name],
    )).rows[0];
    return { ok: true, station: row };
  }
  if (action === "assignItemStation") {
    await client.query(
      "select restaurant_assign_item_station($1, $2, $3)",
      [grant.branch_id, payload?.itemId, payload?.stationId],
    );
    return { ok: true };
  }
  if (action === "updateStation") {
    await client.query(
      "select restaurant_update_station($1, $2, $3)",
      [payload?.stationId, payload?.name, payload?.active !== false],
    );
    return { ok: true };
  }
  if (action === "routeItem") {
    const row = (await client.query(
      "select id, station_code, line_minor from restaurant_route_unassigned_item($1, $2)",
      [payload?.itemId, payload?.stationId],
    )).rows[0];
    return { ok: true, routed: Boolean(row?.station_code), lineMinor: row?.line_minor ?? null };
  }
  if (action === "stockBoard") {
    const lines = (await client.query(
      `select s.ingredient_id, s.unit, s.quantity::text as on_hand,
              m.quantity::text as moved, m.kind, m.created_at,
              (
                select coalesce(sum(c.quantity), 0)::text
                from restaurant_consumption_movements c
                where c.branch_id = s.branch_id and c.ingredient_id = s.ingredient_id and c.unit = s.unit
                  and c.kind = 'consume'
                  and (c.created_at at time zone 'Asia/Riyadh')::date = (now() at time zone 'Asia/Riyadh')::date
              ) as consumed_today,
              names.name
       from restaurant_staging_stock s
       left join lateral (
         select quantity, kind, created_at
         from restaurant_consumption_movements
         where branch_id = s.branch_id and ingredient_id = s.ingredient_id and unit = s.unit
         order by created_at desc
         limit 1
       ) m on true
       left join (
         select distinct on (line->>'ingredientId') line->>'ingredientId' as ingredient_id, line->>'name' as name
         from restaurant_recipe_snapshots snap
         cross join lateral jsonb_array_elements(snap.document->'lines') line
         where snap.branch_id = $1 and snap.approved is true
         order by line->>'ingredientId'
       ) names on names.ingredient_id = s.ingredient_id
       where s.branch_id = $1
       order by s.ingredient_id
       limit 40`,
      [grant.branch_id],
    )).rows.map((row) => {
      const onHand = Number(row.on_hand);
      const moved = Number(row.moved);
      const before = row.kind === "consume" && Number.isFinite(onHand) && Number.isFinite(moved) ? onHand + moved : null;
      return {
        ingredientId: row.ingredient_id,
        name: row.name || null,
        unit: row.unit,
        onHand: roundedQuantity(onHand),
        before: before == null ? null : roundedQuantity(before),
        moved: roundedQuantity(moved),
        kind: row.kind,
        consumedToday: roundedQuantity(row.consumed_today),
        low: lowOnHand(row.unit, onHand),
        lowBelow: lowPar(row.unit),
        negative: Number.isFinite(onHand) && onHand < 0,
      };
    });
    return { ok: true, lines };
  }
  if (action === "addItem" || action === "sendItems") {
    const sessionId = payload[0];
    const lines = action === "sendItems" ? (Array.isArray(payload[1]) ? payload[1] : []) : [payload[1]];
    if (!lines.length) throw new Error("item_not_in_menu");
    const order = (await client.query(
      `select o.id, s.table_id, nullif(trim(g.allergies), '') as allergies
       from restaurant_orders o
       join restaurant_sessions s on s.id = o.session_id
       left join restaurant_reservations r on r.id = s.reservation_id
       left join restaurant_guests g on g.id = r.guest_id
       where o.session_id = $1
       limit 1`,
      [sessionId],
    )).rows[0];
    if (!order) throw new Error("order_not_found");
    const guestAllergy = order.allergies || "";
    const unrouted = [];
    const batch = [];
    let saved = null;
    for (const item of lines) {
      const known = menuItem(item?.itemId);
      if (!known) throw new Error("item_not_in_menu");
      const quantity = Number(item?.quantity || 1);
      const requestedIds = Array.isArray(item?.modifierIds) ? item.modifierIds.map(String) : [];
      const drafts = splitDraftInstructions(known, requestedIds);
      if (!drafts.ok) throw new Error(drafts.reason);
      const preparationId = item?.preparationId || drafts.modifierIds.find((id) => EGG_PREPARATIONS.some((option) => option.id === id)) || "";
      const modifierIds = drafts.modifierIds.filter((id) => !EGG_PREPARATIONS.some((option) => option.id === id));
      const checked = validateOrderLine({
        item: known,
        preparationId,
        modifierIds,
        allowedAddonIds: addonIdsByItem.get(String(known.id)) || new Set(),
        addonById,
        branchId: grant.branch_id,
      });
      if (!checked.ok) throw new Error(checked.reason);
      const noteText = [item?.instructions, drafts.instruction].filter(Boolean).join(". ");
      const sectionName = (menu.sections || []).find((row) => String(row.id) === String(known.section_id))?.name_en || "";
      const forcedCourse = serviceCourse(sectionName);
      const course = forcedCourse || item?.course;
      const noteBody = forcedCourse ? noteText.replace(/Course:\s*[^.]*/, `Course: ${forcedCourse}`) : noteText;
      const note = noteBody ? noteBody.slice(0, 140) : null;
      const allergyNames = allergenIdsByItem.get(String(known.id)) || [];
      const allergyParts = [...allergyNames];
      if (guestAllergy && !allergyParts.some((name) => name.toLowerCase() === guestAllergy.toLowerCase())) allergyParts.push(guestAllergy);
      const allergy = allergyParts.length ? allergyParts.join(", ") : null;
      const clientKey = item?.clientKey ? String(item.clientKey).slice(0, 80) : "";
      if (action === "sendItems") {
        const modifiers = [];
        if (checked.preparation) modifiers.push({ id: checked.preparation.id, name: checked.preparation.name, price: 0 });
        for (const id of checked.modifierIds) {
          const addon = addonById.get(String(id));
          if (!addon) throw new Error("modifier_not_available");
          modifiers.push({ id: addon.id, name: addon.name_en || addon.name, price: addon.price });
        }
        const priced = buildPriceSnapshot({ item: known, quantity, modifiers });
        if (!priced) throw new Error("price_unavailable");
        if (!clientKey) throw new Error("client_key_required");
        const sectionName = (menu.sections || []).find((row) => String(row.id) === String(known.section_id))?.name_en || "";
        batch.push({
          catalogue_item_id: priced.catalogueItemId,
          item_name: priced.name,
          quantity: priced.quantity,
          note,
          allergy,
          client_key: clientKey,
          base_unit_minor: priced.baseUnitMinor,
          modifiers: priced.modifiers,
          unit_minor: priced.unitMinor,
          line_minor: priced.lineMinor,
          currency: priced.currency,
          tax_minor: priced.taxMinor,
          route_ids: routeIdsFor(known),
          station_code: grant.branch_id === "khobar"
            ? khobarAutomaticStation({ id: known.id, sku: known.sku || "", name: known.name_en || known.name, section: sectionName })
            : null,
          course: recordedCourse(forcedCourse || item?.course),
          category_name: typeof known.category_name === "string" && known.category_name.trim() ? known.category_name.trim().slice(0, 80) : null,
        });
        continue;
      }
      saved = await submitPricedItem(client, {
        orderId: order.id,
        known,
        quantity,
        checked,
        note,
        allergy,
        clientKey,
        branchId: grant.branch_id,
        course,
      });
      if (saved?.ok && clientKey) {
        await client.query("delete from restaurant_waiter_drafts where session_id = $1 and client_key = $2", [sessionId, clientKey]);
      }
      if (saved?.reason === "station_not_configured") unrouted.push(item?.name || item?.itemId);
    }
    if (action !== "sendItems") {
      const line = lines[0] || {};
      const known = menuItem(line?.itemId);
      const clientKey = line?.clientKey ? String(line.clientKey).slice(0, 80) : "";
      const station = saved?.stationCode || null;
      const itemPatch = {
        sessions: [{ id: sessionId, tableId: order.table_id, status: "open" }],
        orders: [{
          id: order.id,
          sessionId,
          items: [{
            id: `sent-${clientKey || known?.id || "item"}`,
            clientKey,
            name: known?.name_en || known?.name || line?.name || "Item",
            quantity: Number(line?.quantity || 1),
            price: Number.isFinite(saved?.lineMinor) ? saved.lineMinor / 100 : null,
            station,
            status: "queued",
          }],
        }],
        tickets: station ? [{
          id: `ticket:${order.id}:${station}`,
          orderId: order.id,
          sessionId,
          station,
          status: "queued",
        }] : [],
        bills: await billSlice(client, sessionId),
      };
      return saved?.ok ? { ...saved, patch: itemPatch } : saved;
    }
    const keys = [...new Set(batch.map((row) => row.client_key))];
    const stored = (await client.query(
      `select r.client_key,
              (restaurant_submit_priced_item(
                $2, r.catalogue_item_id, r.item_name, r.quantity, r.note, r.allergy, r.client_key,
                r.base_unit_minor, r.modifiers, r.unit_minor, r.line_minor, r.currency, r.tax_minor,
                coalesce(
                  (select s.id from restaurant_item_stations a
                    join restaurant_stations s on s.id = a.station_id
                    where a.branch_id = $3 and a.catalogue_item_id in (select jsonb_array_elements_text(r.route_ids)) and s.active is true
                    limit 1),
                  (select s.id from restaurant_stations s
                    where s.branch_id = $3 and s.code = r.station_code and s.active is true
                    limit 1)
                )
              )).station_code as station_code
       from jsonb_to_recordset($1::jsonb) as r(
         catalogue_item_id text, item_name text, quantity int, note text, allergy text, client_key text,
         base_unit_minor int, modifiers jsonb, unit_minor int, line_minor int, currency text, tax_minor int,
         route_ids jsonb, station_code text, course text, category_name text
       )`,
      [JSON.stringify(batch), order.id, grant.branch_id],
    )).rows;
    if (stored.length !== keys.length) throw new Error("item_not_stored");
    await client.query(
      `with updated as (
         update restaurant_order_items item
         set channel_name = coalesce(item.channel_name, 'waiter_pos'),
             category_name = coalesce(item.category_name, r.category_name),
             course = case when r.course is not null and item.course_source is null then r.course else item.course end,
             course_source = case when r.course is not null and item.course_source is null then 'recorded' else item.course_source end
         from jsonb_to_recordset($1::jsonb) as r(client_key text, course text, category_name text)
         where item.order_id = $2 and item.client_key = r.client_key
         returning 1
       )
       delete from restaurant_waiter_drafts
       where session_id = $3 and client_key = any($4::text[])`,
      [JSON.stringify(batch.map((row) => ({ client_key: row.client_key, course: row.course, category_name: row.category_name }))), order.id, sessionId, keys],
    );
    for (const row of stored) {
      if (!row.station_code) unrouted.push(row.client_key);
    }
    const stations = [...new Set(stored.map((row) => row.station_code).filter(Boolean))];
    return {
      ok: true,
      sent: stored.length,
      unrouted,
      patch: {
        sessions: [{ id: sessionId, tableId: order.table_id, status: "open" }],
        orders: [{
          id: order.id,
          sessionId,
          items: batch.map((row) => ({
            id: `sent-${row.client_key}`,
            clientKey: row.client_key,
            name: row.item_name,
            quantity: row.quantity,
            price: row.line_minor / 100,
            station: stored.find((item) => item.client_key === row.client_key)?.station_code || row.station_code,
            status: "queued",
          })),
        }],
        tickets: stations.map((station) => ({
          id: `ticket:${order.id}:${station}`,
          orderId: order.id,
          sessionId,
          station,
          status: "queued",
        })),
        bills: await billSlice(client, sessionId),
      },
    };
  }
  if (action === "saveDraft" || action === "holdDrafts" || action === "deleteDraft") {
    const body = payload || {};
    if (action === "holdDrafts") {
      await client.query(
        "update restaurant_waiter_drafts set held = true where session_id = $1 and course = $2 and branch_id = $3",
        [body.sessionId, body.course, grant.branch_id],
      );
      return { ok: true };
    }
    if (action === "deleteDraft") {
      await client.query(
        "delete from restaurant_waiter_drafts where session_id = $1 and client_key = $2 and branch_id = $3",
        [body.sessionId, body.clientKey, grant.branch_id],
      );
      return { ok: true };
    }
    const unitMinor = Number.isFinite(Number(body.unitPrice)) ? Math.round(Number(body.unitPrice) * 100) : null;
    await client.query(
      `insert into restaurant_waiter_drafts
        (id, branch_id, session_id, client_key, item_id, item_name, quantity, modifier_ids, instructions, course, held, unit_minor, seat_number)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       on conflict (session_id, client_key) do update set
         quantity = excluded.quantity, instructions = excluded.instructions, course = excluded.course,
         held = excluded.held, unit_minor = excluded.unit_minor, item_name = excluded.item_name,
         seat_number = excluded.seat_number`,
      [
        body.id || `draft-${body.clientKey}`,
        grant.branch_id,
        body.sessionId,
        body.clientKey,
        body.itemId,
        body.name,
        Number(body.quantity) || 1,
        body.modifierIds || [],
        body.instructions || null,
        body.course || "Mains",
        body.held === true,
        unitMinor,
        Number.isInteger(body.seat) ? body.seat : null,
      ],
    );
    return { ok: true };
  }
  if (action === "markServed" || action === "setKitchenStatus") {
    const orderId = action === "markServed" ? (Array.isArray(payload) ? payload[0] : payload) : payload[0];
    const status = action === "markServed" ? "served" : payload[1];
    const station = action === "setKitchenStatus" ? payload[2] : null;
    const actorRole = await stationActorRole(client, grant.branch_id, grant.role);
    if (action === "setKitchenStatus") {
      if (!["accepted", "preparing", "ready", "served", "cancelled"].includes(status)) {
        throw new Error("status_invalid");
      }
      if (!["kitchen", "chef", "bar", "barista", "supervisor", "manager", "administrator"].includes(actorRole)) {
        throw new Error("role_forbidden");
      }
      if (station && station !== "pass" && !stageRoleAllowed(actorRole, station)) {
        throw new Error("role_forbidden");
      }
      if ((!station || station === "pass") && ["bar", "barista"].includes(actorRole)) {
        throw new Error("role_forbidden");
      }
    } else if (!["waiter", "food_runner", "runner", "kitchen", "chef", "bar", "barista", "supervisor", "manager", "administrator"].includes(actorRole)) {
      throw new Error("role_forbidden");
    }
    const ord = (await client.query(
      `select o.id, s.status as session_status
       from restaurant_orders o
       join restaurant_sessions s on s.id = o.session_id
       where (o.id = $1 or o.session_id = $1) and o.branch_id = $2
       limit 1`,
      [orderId, grant.branch_id],
    )).rows[0];
    if (!ord) throw new Error("order_not_found");
    if (ord.session_status !== "open") throw new Error("session_not_open");
    const id = ord.id;
    const scopedStation = station && station !== "pass" ? station : null;
    const scopedRows = (await client.query(
      `select i.id, i.status, i.collected_at, i.delivered_at, i.station_code, i.line_minor, b.finalized_at,
              exists (
                select 1 from restaurant_preparation_stages stage
                where stage.order_item_id = i.id and stage.status in ('waiting', 'preparing')
              ) as has_open_stage
       from restaurant_order_items i
       left join restaurant_bills b on b.id = i.bill_id
       where i.order_id = $1 and i.branch_id = $2 and i.status <> 'cancelled'
         and ($3::text is null or i.station_code = $3)
       order by i.id`,
      [id, grant.branch_id, scopedStation],
    )).rows.filter((row) => {
      if (scopedStation || status === "cancelled") return true;
      if (row.line_minor != null && !row.station_code) return false;
      if (["bar", "barista"].includes(actorRole) && row.station_code !== "bar") return false;
      if (["kitchen", "chef"].includes(actorRole) && row.station_code === "bar") return false;
      return true;
    });
    if (scopedStation && scopedRows.length === 0) throw new Error("station_not_on_ticket");
    let eligible = 0;
    let blockedFinalized = 0;
    let blockedTransition = 0;
    let blockedOpenStage = 0;
    let alreadyAtTarget = 0;
    for (const row of scopedRows) {
      const verdict = evaluateItemTransition(row, status);
      if (verdict.state === "eligible") eligible += 1;
      else if (verdict.state === "blocked_finalized") blockedFinalized += 1;
      else if (verdict.state === "blocked_transition") blockedTransition += 1;
      else if (verdict.state === "blocked_open_stage") blockedOpenStage += 1;
      else if (verdict.state === "already_at_target") alreadyAtTarget += 1;
    }
    if (status === "cancelled") {
      if (blockedFinalized > 0) throw new Error("bill_finalized");
    } else if (eligible === 0) {
      if (blockedFinalized > 0) throw new Error("bill_finalized");
      if (blockedTransition > 0 || alreadyAtTarget > 0) throw new Error("transition_not_allowed");
      if (blockedOpenStage > 0) throw new Error("preparation_incomplete");
      if (scopedStation) throw new Error("station_not_on_ticket");
    }
    let updated = 0;
    if (scopedStation) {
      updated = Number((await client.query(
        "select restaurant_set_station_status($1, $2, $3) as updated",
        [id, scopedStation, status],
      )).rows[0]?.updated || 0);
      if (!updated) throw new Error("transition_not_allowed");
    } else {
      updated = Number((await client.query(
        "select restaurant_set_order_status($1, $2) as updated",
        [id, status],
      )).rows[0]?.updated || 0);
    }
    const consume = [];
    if (updated > 0 && (status === "ready" || status === "cancelled")) {
      const changed = (await client.query(
        `select id from restaurant_order_items
         where order_id = $1 and branch_id = $2 and status = $3
           and ($4::text is null or station_code = $4)`,
        [id, grant.branch_id, status, scopedStation],
      )).rows;
      consume.push(...changed.map((row) => row.id));
    }
    return {
      ok: true,
      consume,
      patch: {
        tickets: [{
          id: `ticket:${id}:${scopedStation || "kitchen"}`,
          orderId: id,
          station: scopedStation || "kitchen",
          status,
        }],
        orders: [{ id, itemsStatus: status, station: scopedStation }],
      },
    };
  }
  if (action === "confirmAffogatoHandoff") {
    if (!serviceActionAllowed(grant.role, "confirmAffogatoHandoff")) {
      throw new Error("runner_required");
    }
    const itemId = payload?.itemId || payload;
    let recorded;
    try {
      recorded = (await client.query(
        "select restaurant_confirm_affogato_handoff($1, $2) as handoff",
        [itemId, grant.role],
      )).rows[0]?.handoff;
    } catch (error) {
      const message = String(error?.message || "");
      if (message.includes("runner_required")) throw new Error("runner_required");
      if (message.includes("item_not_found")) throw new Error("item_not_found");
      if (message.includes("affogato_stages_required")) throw new Error("affogato_stages_required");
      if (message.includes("kitchen_incomplete")) throw new Error("kitchen_incomplete");
      if (message.includes("session_not_open")) throw new Error("session_not_open");
      if (message.includes("branch_forbidden")) throw new Error("branch_forbidden");
      if (message.includes("role_forbidden")) throw new Error("role_forbidden");
      throw error;
    }
    const handoff = handoffFromDbRow(recorded) || recorded;
    return {
      ok: true,
      idempotent: recorded?.idempotent === true,
      handoff: {
        orderItemId: handoff?.orderItemId || itemId,
        confirmed: true,
        confirmedByRole: handoff?.confirmedByRole || recorded?.confirmedByRole || grant.role,
        confirmedAt: handoff?.confirmedAt || recorded?.confirmedAt || null,
        event: handoff?.event || "kitchen_to_bar_runner_handoff",
      },
    };
  }
  if (action === "setItemStatus") {
    const actorRole = await stationActorRole(client, grant.branch_id, grant.role);
    const [itemId, status] = payload;
    if (!["accepted", "preparing", "ready", "served", "cancelled"].includes(status)) {
      throw new Error("status_invalid");
    }
    if (status !== "cancelled" && !["kitchen", "chef", "bar", "barista", "supervisor", "manager", "administrator"].includes(actorRole)) {
      throw new Error("role_forbidden");
    }
    const itemRow = (await client.query(
      `select i.order_id, i.station_code, i.status, i.collected_at, i.delivered_at, b.finalized_at, s.status as session_status
       from restaurant_order_items i
       join restaurant_orders o on o.id = i.order_id
       join restaurant_sessions s on s.id = o.session_id
       left join restaurant_bills b on b.id = i.bill_id
       where i.id = $1 and i.branch_id = $2`,
      [itemId, grant.branch_id],
    )).rows[0];
    if (!itemRow || itemRow.status === "cancelled") throw new Error("item_not_found");
    if (itemRow.session_status !== "open") throw new Error("session_not_open");
    const staged = await advancePreparationStage(client, { itemId, status, role: actorRole, branchId: grant.branch_id });
    if (staged.handled) {
      await recordItemTransitions(client, itemRow.order_id, null, email, itemId);
      return { ok: true, preparation: staged.label, consumption: { post: false, reason: "stage_recipe_not_split" } };
    }
    if (status !== "cancelled") {
      if (["bar", "barista"].includes(actorRole) && itemRow.station_code !== "bar") {
        throw new Error("role_forbidden");
      }
      if (["kitchen", "chef"].includes(actorRole) && itemRow.station_code === "bar") {
        throw new Error("role_forbidden");
      }
    }
    const verdict = evaluateItemTransition(itemRow, status);
    if (verdict.state === "blocked_finalized") throw new Error("bill_finalized");
    if (verdict.state === "blocked_transition" || verdict.state === "already_at_target") {
      throw new Error("transition_not_allowed");
    }
    await client.query("select restaurant_set_item_status($1, $2)", [itemId, status]);
    await recordItemTransitions(client, itemRow.order_id, null, email, itemId);
    const hasStages = (await client.query(
      "select 1 from restaurant_preparation_stages where order_item_id = $1 and branch_id = $2 limit 1",
      [itemId, grant.branch_id],
    )).rowCount > 0;
    const consumption = hasStages
      ? { post: false, reason: "stage_recipe_not_split" }
      : await postKitchenConsumption(client, itemId, status, grant.branch_id);
    return { ok: true, consumption };
  }
  if (action === "changeItemCourse") {
    const course = recordedCourse(payload?.course);
    if (!course) throw new Error("course_invalid");
    const item = (await client.query(
      `select i.status, b.finalized_at
       from restaurant_order_items i
       left join restaurant_bills b on b.id = i.bill_id
       where i.id = $1 and i.branch_id = $2`,
      [payload.itemId, grant.branch_id],
    )).rows[0];
    if (!item) throw new Error("item_not_found");
    if (item.status === "served" || item.status === "cancelled" || item.finalized_at) throw new Error("course_locked");
    const allowed = (await client.query(
      "select duty from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2 and duty in ('manager', 'waiter')",
      [email, grant.branch_id],
    )).rows[0];
    if (!allowed) throw new Error("role_forbidden");
    const updated = await client.query(
      "update restaurant_order_items set course = $2, course_source = 'recorded' where id = $1 and branch_id = $3 returning id",
      [payload.itemId, course, grant.branch_id],
    );
    if (!updated.rowCount) return { ok: false, reason: "course_not_recorded" };
    return { ok: true, course, courseSource: "recorded" };
  }
  if (action === "markLeft") {
    const reservationId = Array.isArray(payload) ? payload[0] : payload?.reservationId;
    const requested = Array.isArray(payload) ? payload[1] : payload?.turnover;
    let turnover = requested === "cleaning" ? "cleaning" : requested === "release" ? "release" : "immediate";
    const auto = (await client.query(
      "select auto_clean from restaurant_turnover_settings where branch_id = $1",
      [grant.branch_id],
    )).rows[0];
    if (turnover === "release") {
      const manager = (await client.query(
        "select 1 from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2 and duty = 'manager'",
        [email, grant.branch_id],
      )).rows[0];
      if (!manager) throw new Error("role_forbidden");
      if (auto?.auto_clean) {
        await client.query(
          "select restaurant_record_incident($1, 'turnover_override', 'reservation', $2, $3, $4)",
          [grant.branch_id, String(reservationId), "Manager released the table without cleaning.", "The bill was not changed."],
        );
      }
    } else if (auto?.auto_clean) {
      turnover = "cleaning";
    }
    if (!reservationId) throw new Error("reservation_required");
    const session = (await client.query(
      "select id from restaurant_sessions where reservation_id = $1 and status = 'open'",
      [reservationId],
    )).rows[0];
    if (!session) throw new Error("session_not_open");
    const kitchen = (await client.query(
      `select count(*)::int as n
       from restaurant_order_items i
       join restaurant_orders o on o.id = i.order_id
       where o.session_id = $1 and i.status not in ('served', 'cancelled')`,
      [session.id],
    )).rows[0].n;
    const priced = (await client.query(
      `select count(*) filter (where i.line_minor is null and i.status <> 'cancelled')::int as missing,
              coalesce(sum(i.line_minor) filter (where i.status <> 'cancelled'), 0)::int as minor
       from restaurant_order_items i
       join restaurant_orders o on o.id = i.order_id
       where o.session_id = $1`,
      [session.id],
    )).rows[0];
    const discounts = (await client.query(
      `select coalesce(sum(amount_minor), 0)::int as minor
       from restaurant_adjustments
       where session_id = $1 and kind = 'discount'`,
      [session.id],
    )).rows[0].minor;
    const paid = (await client.query(
      `select coalesce(sum(p.amount_minor), 0)::int as minor
       from restaurant_payments p
       join restaurant_bills b on b.id = p.bill_id
       where b.session_id = $1`,
      [session.id],
    )).rows[0].minor;
    const refunded = (await client.query(
      `select coalesce(sum(amount_minor), 0)::int as minor
       from restaurant_drawer_entries
       where session_id = $1 and kind = 'refund'`,
      [session.id],
    )).rows[0].minor;
    const balance = Number(priced.missing) > 0
      ? null
      : coveredBalance({
        chargesMinor: Number(priced.minor),
        discountsMinor: Number(discounts),
        paymentsMinor: Number(paid),
        refundsMinor: Number(refunded),
      });
    const outstandingMinor = balance ? balance.owedMinor : null;
    const decision = departureDecision({ outstandingMinor, openKitchen: kitchen, turnover: turnover === "cleaning" ? "cleaning" : "immediate" });
    if (!decision.ok) throw new Error(decision.reason);
    const bill = (await client.query(
      "select id from restaurant_bills where session_id = $1 and status = 'open' and position(':check:' in id) = 0 order by created_at limit 1",
      [session.id],
    )).rows[0];
    if (!bill) {
      await client.query("select restaurant_open_bill($1, $2)", [`bill:${session.id}`, session.id]);
    }
    const parents = (await client.query(
      `select id from restaurant_bills
       where session_id = $1 and status = 'open' and finalized_at is null and position(':check:' in id) = 0
       order by created_at`,
      [session.id],
    )).rows;
    for (const parent of parents) {
      await client.query("select restaurant_finalize_simulated_bill($1)", [parent.id]);
    }
    await client.query("select restaurant_close_paid($1)", [session.id]);
    if (decision.release === "available") {
      const tables = (await client.query(
        "select table_id from restaurant_session_tables where session_id = $1",
        [session.id],
      )).rows;
      for (const row of tables) {
        await client.query("select restaurant_set_table_hold($1, $2)", [row.table_id, null]);
      }
    }
    return {
      ok: true,
      turnover: decision.release,
      paymentCaptured: false,
      settlement: balance?.settlement || "paid",
      owedMinor: outstandingMinor,
    };
  }
  if (action === "transferTable") {
    const [sessionId, tableId] = payload;
    const revision = (await client.query("select revision from restaurant_sessions where id = $1", [sessionId])).rows[0]?.revision;
    await client.query("select restaurant_move_table($1, $2, $3)", [sessionId, tableId, revision]);
    return { ok: true };
  }
  if (action === "combineTables") {
    const [sessionId, tableIds] = payload;
    let revision = (await client.query("select revision from restaurant_sessions where id = $1", [sessionId])).rows[0]?.revision;
    for (const tableId of tableIds || []) {
      await client.query("select restaurant_join_tables($1, $2, $3)", [sessionId, tableId, revision]);
      revision += 1;
    }
    return { ok: true };
  }
  if (action === "markNoShow") {
    const id = Array.isArray(payload) ? payload[0] : payload?.id || payload;
    const revision = (await client.query("select revision from restaurant_reservations where id = $1", [id])).rows[0]?.revision;
    await client.query("select restaurant_mark_no_show($1, $2)", [id, revision]);
    return { ok: true };
  }
  if (action === "updateReservation") {
    const body = payload || {};
    const revision = (await client.query("select revision from restaurant_reservations where id = $1", [body.id])).rows[0]?.revision;
    await client.query(
      "select restaurant_update_reservation($1, $2, $3, $4, $5)",
      [body.id, revision, Number(body.partySize), body.date || null, body.time || null],
    );
    return { ok: true };
  }
  if (action === "cancelReservation") {
    const id = Array.isArray(payload) ? payload[0] : payload;
    const revision = (await client.query("select revision from restaurant_reservations where id = $1", [id])).rows[0]?.revision;
    await client.query("select restaurant_cancel_reservation($1, $2)", [id, revision]);
    return { ok: true };
  }
  if (action === "bookWaitlist") {
    const id = Array.isArray(payload) ? payload[0] : payload?.id;
    const date = Array.isArray(payload) ? payload[1] : payload?.date;
    const time = Array.isArray(payload) ? payload[2] : payload?.time;
    await client.query("select restaurant_book_waitlist($1, $2, $3)", [id, date || null, time || null]);
    return { ok: true };
  }
  if (action === "cancelWaitlist") {
    await client.query("select restaurant_cancel_waitlist($1)", [payload?.id || payload]);
    return { ok: true };
  }
  if (action === "seatWaitlist") {
    const reservation = (await client.query(
      "select restaurant_seat_waitlist($1, $2) as id",
      [payload.id, payload.tableId],
    )).rows[0];
    return { ok: true, reservation };
  }
  if (action === "updateGuest") {
    await client.query("select restaurant_update_guest($1, $2::jsonb)", [payload.id, JSON.stringify(payload.patch || {})]);
    return { ok: true };
  }
  if (action === "addWaitlist") {
    await client.query("select restaurant_add_waitlist($1, $2, $3)", [grant.branch_id, payload.guestName || payload.name, Number(payload.partySize)]);
    return { ok: true };
  }
  if (action === "setTableHold") {
    const tableId = payload[0];
    const hold = payload[1];
    if (hold) {
      const blocked = (await client.query(
        `select t.id from restaurant_tables t
         where t.id = $1 and t.branch_id = $2 and (
           exists (select 1 from restaurant_sessions s where s.table_id = t.id and s.status = 'open')
           or exists (
             select 1 from restaurant_session_tables st
             join restaurant_sessions s on s.id = st.session_id
             where st.table_id = t.id and s.branch_id = t.branch_id and s.status = 'open'
           )
           or exists (
             select 1 from restaurant_reservations r
             where r.table_id = t.id and r.status in ('booked', 'arrived', 'seated')
           )
         )`,
        [tableId, grant.branch_id],
      )).rows[0];
      if (blocked) throw new Error("active_service_protected");
    }
    await client.query("select restaurant_set_table_hold($1, $2)", [tableId, hold]);
    return { ok: true };
  }
  if (action === "saveLayout") {
    const allowed = (await client.query("select public.restaurant_can($1, 'layout_write') as ok", [grant.branch_id])).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const layouts = Array.isArray(payload.document?.layouts) ? payload.document.layouts : [];
    const active = layouts.find((row) => row.id === payload.document.activeId) || layouts[0];
    if (!Array.isArray(active?.tables)) throw new Error("layout_required");
    // A table in a different saved version does not protect the active ticket.
    const placed = active.tables.filter((table) => table?.id && table.active !== false && !table.removed);
    const busy = (await client.query(
      `select t.id, t.label from restaurant_tables t
       where t.branch_id = $1 and (
         exists (select 1 from restaurant_sessions s where s.table_id = t.id and s.status = 'open')
         or exists (
           select 1 from restaurant_session_tables st
           join restaurant_sessions s on s.id = st.session_id
           where st.table_id = t.id and s.branch_id = t.branch_id and s.status = 'open'
         )
         or exists (
           select 1 from restaurant_reservations r
           where r.table_id = t.id and r.status in ('booked', 'arrived', 'seated')
         )
       )`,
      [grant.branch_id],
    )).rows;
    if (busy.some((row) => {
      const next = placed.find((table) => String(table.id) === String(row.id));
      return !next || String(next.label) !== String(row.label);
    })) throw new Error("active_service_protected");
    const saved = (await client.query(
      "select id, revision from restaurant_save_layout($1, $2, $3::jsonb)",
      [grant.branch_id, payload.name || "Draft", JSON.stringify(payload.document || {})],
    )).rows[0];
    await client.query("select restaurant_publish_layout($1, $2)", [saved.id, saved.revision]);
    return { ok: true };
  }
  if (action === "openBill" || action === "openRound") {
    const sessionId = Array.isArray(payload) ? payload[0] : payload?.sessionId || payload;
    const opened = (await client.query("select id from restaurant_open_billing_round($1)", [sessionId])).rows[0];
    return { ok: true, billId: opened?.id || null, patch: { bills: await billSlice(client, sessionId) } };
  }
  if (action === "pay") {
    return { ok: false, reason: "payment_not_authorized", paymentCaptured: false };
  }
  if (action === "recordSimulatedPayment") {
    const body = Array.isArray(payload) ? payload[1] || {} : payload || {};
    const method = body.tender === "cash" ? "cash" : body.tender === "card" ? "card" : body.tender === "transfer" || body.tender === "other" ? "other" : null;
    if (!method) throw new Error("tender_not_configured");
    const amountMinor = decimalToMinor(body.amount);
    if (amountMinor == null || amountMinor <= 0) throw new Error("amount_invalid");
    const bill = (await client.query(
      `select id from restaurant_bills
       where id = $1 or (session_id = $1 and status = 'open' and finalized_at is null)
       order by case when id = $1 then 0 else 1 end, created_at desc
       limit 1`,
      [body.billId || body.sessionId],
    )).rows[0];
    if (!bill) throw new Error("bill_not_found");
    const row = (await client.query(
      "select id, amount_minor, method from restaurant_record_simulated_payment($1, $2, $3, $4)",
      [bill.id, method, amountMinor, body.idempotencyKey || null],
    )).rows[0];
    return { ok: true, paymentCaptured: false, testMode: true, payment: row };
  }
  if (action === "settleSimulatedCheck") {
    const body = payload || {};
    const allocations = Array.isArray(body.allocations) ? body.allocations : [];
    if (!allocations.length) throw new Error("amount_invalid");
    const prepared = allocations.map((row) => {
      const method = row.tender === "cash" ? "cash" : row.tender === "card" ? "card" : row.tender === "transfer" || row.tender === "other" ? "other" : null;
      if (!method) throw new Error("tender_not_configured");
      const amountMinor = decimalToMinor(row.amount);
      if (amountMinor == null || amountMinor <= 0) throw new Error("amount_invalid");
      if (!row.idempotencyKey) throw new Error("idempotency_key_required");
      return { method, amount_minor: amountMinor, idempotency_key: row.idempotencyKey };
    });
    const settled = await client.query(
      `with target as (
         select id, session_id, status, finalized_at
         from restaurant_bills
         where id = $1 or (session_id = $2 and status = 'open' and finalized_at is null)
         order by case when id = $1 then 0 else 1 end, created_at desc
         limit 1
       ),
       gate as (
         select t.id, t.session_id,
           case
             when t.id is null then 'bill_not_found'
             when t.status <> 'open' or t.finalized_at is not null then 'bill_not_open'
             else null
           end as reason
         from (select 1) seed
         left join target t on true
       ),
       paid as (
         select restaurant_record_simulated_payment(g.id, a.method, a.amount_minor, a.idempotency_key) as id
         from gate g
         cross join jsonb_to_recordset($3::jsonb) as a(method text, amount_minor int, idempotency_key text)
         where g.reason is null
       ),
       finalized as (
         select restaurant_finalize_simulated_bill(g.id) as id
         from gate g
         where g.reason is null and exists (select 1 from paid)
       ),
       closed as (
         select restaurant_close_paid(s.id) as id
         from gate g
         join restaurant_sessions s on s.id = g.session_id and s.status = 'open'
         where g.reason is null and exists (select 1 from finalized)
       ),
       released as (
         select restaurant_set_table_hold(s.table_id, null) as id
         from gate g
         join restaurant_sessions s on s.id = g.session_id
         where g.reason is null and s.table_id is not null and exists (select 1 from closed)
       )
       select g.reason, g.session_id, (
         select s.table_id from restaurant_sessions s where s.id = g.session_id
       ) as table_id
       from gate g left join released r on true`,
      [body.billId || body.sessionId, body.sessionId || body.billId, JSON.stringify(prepared)],
    );
    const reason = settled.rows.find((row) => row.reason)?.reason;
    if (reason === "bill_not_open") return { ok: false, reason: "service_conflict" };
    if (reason) throw new Error(reason);
    const paid = settled.rows.find((row) => row.session_id) || settled.rows[0] || {};
    return {
      ok: true,
      paymentCaptured: false,
      testMode: true,
      patch: {
        sessions: paid.session_id ? [{ id: paid.session_id, status: "closed" }] : [],
        tables: paid.table_id ? [{ id: paid.table_id, status: "open", sessionId: null }] : [],
        bills: body.billId ? [{ id: body.billId, status: "paid", finalizedAt: new Date().toISOString() }] : [],
      },
    };
  }
  if (action === "recordRefund" || action === "recordDrawer") {
    const body = payload || {};
    const tender = body.tender === "card" ? "card" : body.tender === "guest_digital" || body.tender === "transfer" || body.tender === "other" ? "guest_digital" : body.tender === "cash" ? "cash" : null;
    if (!tender) throw new Error("tender_not_configured");
    const kind = action === "recordRefund" ? "refund" : body.kind;
    if (action === "recordRefund" && !body.paymentId) {
      const amountMinor = decimalToMinor(body.amount);
      if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new Error("amount_invalid");
      const reason = String(body.reason || "").trim();
      if (!reason) throw new Error("reason_required");
      const key = body.idempotencyKey ? String(body.idempotencyKey) : null;
      const existing = key
        ? (await client.query(
          "select id, kind, amount_minor from restaurant_drawer_entries where branch_id = $1 and idempotency_key = $2",
          [grant.branch_id, key],
        )).rows[0]
        : null;
      if (existing) return { ok: true, paymentCaptured: false, testMode: true, entry: existing, idempotent: true };
      const row = (await client.query(
        `insert into restaurant_drawer_entries
           (branch_id, session_id, bill_id, kind, tender, amount_minor, reason, actor_email, tenant_id, idempotency_key)
         values ($1, $2, $3, 'refund', $4, $5, $6, public.nac_auth_email(), public.restaurant_branch_tenant($1), $7)
         returning id, kind, amount_minor`,
        [grant.branch_id, body.sessionId || null, body.billId || null, tender, amountMinor, reason, key],
      )).rows[0];
      return { ok: true, paymentCaptured: false, testMode: true, entry: row };
    }
    const row = (await client.query(
      "select id, kind, amount_minor from restaurant_record_drawer_entry($1, $2, $3, $4, $5, $6, $7, $8)",
      [kind, tender, decimalToMinor(body.amount), body.reason, body.paymentId || null, body.sessionId || null, body.billId || null, body.idempotencyKey || null],
    )).rows[0];
    return { ok: true, paymentCaptured: false, testMode: true, entry: row };
  }
  if (action === "complimentaryItem") {
    const body = payload || {};
    const line = (await client.query("select line_minor from restaurant_order_items where id = $1", [body.itemId])).rows[0];
    if (!Number.isInteger(line?.line_minor)) throw new Error("price_snapshot_required");
    await client.query(
      "select restaurant_record_adjustment($1, 'complimentary', $2, 'item', $3, null, $4, $5, null)",
      [body.billId, body.itemId, line.line_minor, body.reason, body.idempotencyKey || null],
    );
    return { ok: true, paymentCaptured: false, testMode: true };
  }
  if (action === "transferItem") {
    const body = payload || {};
    await client.query("select restaurant_transfer_item($1, $2, $3)", [body.itemId, body.targetBillId, body.reason]);
    return { ok: true, paymentCaptured: false, testMode: true };
  }
  if (action === "cancelOrder") {
    const body = payload || {};
    const reason = String(body.reason || "").trim();
    if (!reason) throw new Error("reason_required");
    const lines = (await client.query(
      `select i.id from restaurant_order_items i
       join restaurant_orders o on o.id = i.order_id
       join restaurant_bills b on b.session_id = o.session_id
       where b.id = $1 and b.finalized_at is null and i.status <> 'cancelled'
         and (i.bill_id is null or i.bill_id = b.id)`,
      [body.billId],
    )).rows;
    for (const line of lines) {
      await client.query(
        "select restaurant_record_adjustment($1, 'void', $2, 'item', null, null, $3, $4, null)",
        [body.billId, line.id, reason, `cancel:${line.id}`],
      );
    }
    return { ok: true, paymentCaptured: false, testMode: true, voided: lines.length };
  }
  if (action === "finalizeBill") {
    const billId = payload?.billId || payload;
    const row = (await client.query(
      "select gross_minor, vat_minor, taxable_minor, tax_treatment from restaurant_finalize_simulated_bill($1)",
      [billId],
    )).rows[0];
    return { ok: true, paymentCaptured: false, testMode: true, bill: row };
  }
  if (action === "openShift") {
    const row = (await client.query(
      "select id, opening_float_minor from restaurant_open_shift($1, $2)",
      [grant.branch_id, decimalToMinor(payload?.openingFloat)],
    )).rows[0];
    return { ok: true, testMode: true, shift: row, paymentCaptured: false };
  }
  if (action === "closeShift") {
    const row = (await client.query(
      "select id, expected_cash_minor, counted_cash_minor, variance_minor, detail from restaurant_close_shift($1, $2, $3)",
      [payload?.shiftId, decimalToMinor(payload?.countedCash), payload?.note],
    )).rows[0];
    return { ok: true, testMode: true, shift: row, paymentCaptured: false };
  }
  if (action === "requestDiscount") {
    const allowed = (await client.query("select public.restaurant_can($1, 'bill_read') as ok", [grant.branch_id])).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const body = payload || {};
    const reason = String(body.reason || "").trim();
    if (!reason) throw new Error("reason_required");
    const bill = (await client.query(
      "select id, status from restaurant_bills where id = $1 or session_id = $1 limit 1",
      [body.billId || body.sessionId],
    )).rows[0];
    if (!bill || bill.status !== "open") throw new Error("bill_not_open");
    const amountMinor = decimalToMinor(body.amount ?? 5);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new Error("discount_exceeds_total");
    await client.query(
      "select restaurant_record_adjustment($1, 'discount_request', null, 'amount', $2, null, $3, $4, null)",
      [bill.id, amountMinor, reason, body.idempotencyKey || null],
    );
    return { ok: true, paymentCaptured: false };
  }
  if (action === "approveDiscount") {
    await client.query("select restaurant_approve_discount_request($1, $2)", [payload?.requestId, payload?.billId || null]);
    return { ok: true, paymentCaptured: false };
  }
  if (action === "discountBill" || action === "voidItem" || action === "splitBill") {
    const body = payload || {};
    const reason = String(body.reason || "").trim();
    if (!reason) throw new Error("reason_required");
    if (body.basis === "guest" && !Number.isInteger(Number(body.partySize))) {
      const party = (await client.query(
        `select r.party_size from restaurant_bills b
         join restaurant_sessions s on s.id = b.session_id
         join restaurant_reservations r on r.id = s.reservation_id
         where b.id = $1`,
        [body.billId || body.sessionId],
      )).rows[0];
      if (!Number.isInteger(party?.party_size) || party.party_size < 2) throw new Error("guest_assignment_missing");
      body.parts = party.party_size;
      body.basis = "guest";
    }
    const bill = (await client.query(
      "select id, session_id, status from restaurant_bills where id = $1 or session_id = $1 limit 1",
      [body.billId || body.sessionId],
    )).rows[0];
    if (!bill || String(bill.id).includes(":check:")) throw new Error("bill_not_found");
    const key = body.idempotencyKey ? String(body.idempotencyKey) : null;
    if (key) {
      const existing = (await client.query(
        "select id from restaurant_adjustments where bill_id = $1 and idempotency_key = $2",
        [bill.id, key],
      )).rows[0];
      if (existing) return { ok: true, paymentCaptured: false, idempotent: true };
    }
    const lines = (await client.query(
      `select i.id, i.item_name, i.quantity, i.modifier_ids, i.status, i.line_minor
       from restaurant_order_items i
       join restaurant_orders o on o.id = i.order_id
       where o.session_id = $1 and i.status <> 'cancelled'`,
      [bill.session_id],
    )).rows;
    const priced = lines.map((line) => ({
      ...line,
      minor: Number.isInteger(line.line_minor) ? line.line_minor : (/^\d+$/.test(String(line.line_minor ?? "")) ? Number(line.line_minor) : null),
      provenance: Number.isInteger(line.line_minor) ? "snapshot" : "reconstructed",
    }));
    if (priced.some((line) => line.minor == null)) throw new Error("price_snapshot_required");
    const totalMinor = priced.reduce((sum, line) => sum + line.minor, 0);
    const prior = (await client.query(
      "select kind, item_id, amount_minor, check_bill_id from restaurant_adjustments where bill_id = $1",
      [bill.id],
    )).rows;
    const usedMinor = prior.reduce((sum, row) => {
      if (!Number.isInteger(row.amount_minor)) return sum;
      if (row.kind === "discount") return sum + row.amount_minor;
      if (row.kind === "split" && row.check_bill_id) return sum + row.amount_minor;
      return sum;
    }, 0);
    const paidMinor = (await client.query(
      "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_payments where bill_id = $1",
      [bill.id],
    )).rows[0].minor;
    const availableMinor = totalMinor - usedMinor - paidMinor;
    if (action === "discountBill") {
      const target = body.itemId ? priced.find((line) => line.id === body.itemId) : null;
      if (body.itemId && !target) throw new Error("item_not_found");
      const baseMinor = target ? target.minor : availableMinor;
      const basis = body.basis === "amount" ? "amount" : "percent";
      const value = Number(body.value);
      const amountMinor = basis === "percent" ? percentMinor(baseMinor, value) : decimalToMinor(value);
      if (!Number.isFinite(value) || value <= 0 || (basis === "percent" && value > 100) || amountMinor <= 0 || amountMinor > baseMinor || amountMinor > availableMinor) {
        throw new Error("discount_exceeds_total");
      }
      await client.query(
        "select restaurant_record_adjustment($1, 'discount', $2, $3, $4, null, $5, $6, null)",
        [bill.id, target ? target.id : null, basis, amountMinor, reason, key],
      );
      return { ok: true, paymentCaptured: false, patch: { bills: await billSlice(client, bill.session_id) } };
    }
    if (action === "voidItem") {
      const target = priced.find((line) => line.id === body.itemId);
      if (!target) throw new Error("item_not_found");
      const paid = (await client.query(
        "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_payments where bill_id = $1",
        [bill.id],
      )).rows[0].minor;
      if (paid > totalMinor - target.minor) throw new Error("void_after_payment");
      await client.query(
        "select restaurant_record_adjustment($1, 'void', $2, 'item', null, null, $3, $4, null)",
        [bill.id, body.itemId, reason, key],
      );
      return { ok: true, paymentCaptured: false };
    }
    if (availableMinor <= 0) throw new Error("discount_exceeds_total");
    const chosen = Array.isArray(body.itemIds) && body.itemIds.length
      ? priced.filter((line) => body.itemIds.includes(line.id))
      : null;
    if (chosen && chosen.length !== body.itemIds.length) throw new Error("item_not_found");
    const groups = chosen
      ? [chosen]
      : null;
    if (groups) {
      const selectedMinor = chosen.reduce((sum, line) => sum + line.minor, 0);
      if (selectedMinor <= 0 || selectedMinor > availableMinor) throw new Error("discount_exceeds_total");
      const checkId = `${bill.id}:check:items:${key || randomBytes(4).toString("hex")}`;
      await client.query("select restaurant_open_unpaid_check($1, $2)", [bill.session_id, checkId]);
      await client.query(
        "select restaurant_record_adjustment($1, 'split', null, 'items', $2, $3, $4, $5, $6)",
        [bill.id, selectedMinor, chosen.length, reason, key, checkId],
      );
      return { ok: true, paymentCaptured: false, checks: [checkId] };
    }
    if (Array.isArray(body.amounts)) {
      const amounts = body.amounts.map((value) => decimalToMinor(value));
      if (amounts.some((value) => value == null || value < 0) || amounts.reduce((sum, value) => sum + value, 0) !== availableMinor) {
        throw new Error("allocation_mismatch");
      }
      const checks = [];
      for (let index = 0; index < amounts.length; index += 1) {
        const checkId = `${bill.id}:check:custom:${index + 1}:${key || "custom"}`;
        await client.query("select restaurant_open_unpaid_check($1, $2)", [bill.session_id, checkId]);
        await client.query(
          "select restaurant_record_adjustment($1, 'split', null, 'custom', $2, $3, $4, $5, $6)",
          [bill.id, amounts[index], amounts.length, reason, key ? `${key}:${index + 1}` : null, checkId],
        );
        checks.push(checkId);
      }
      return { ok: true, paymentCaptured: false, checks };
    }
    const parts = Number(body.parts || 2);
    if (!Number.isInteger(parts) || parts < 2 || parts > 12) throw new Error("split_not_supported");
    const baseShare = Math.floor(availableMinor / parts);
    const remainder = availableMinor - baseShare * parts;
    const checks = [];
    for (let index = 0; index < parts; index += 1) {
      const share = baseShare + (index === parts - 1 ? remainder : 0);
      const checkId = `${bill.id}:check:${index + 1}:${key || "equal"}`;
      await client.query("select restaurant_open_unpaid_check($1, $2)", [bill.session_id, checkId]);
      await client.query(
        "select restaurant_record_adjustment($1, 'split', null, 'equal', $2, $3, $4, $5, $6)",
        [bill.id, share, parts, reason, key ? `${key}:${index + 1}` : null, checkId],
      );
      checks.push(checkId);
    }
    return { ok: true, paymentCaptured: false, checks };
  }
  if (action === "closeTable") {
    const sessionId = Array.isArray(payload) ? payload[0] : payload;
    const settled = (await client.query(
      `select
         exists (
           select 1 from restaurant_bills
           where session_id = $1 and finalized_at is not null
         ) as has_final,
         exists (
           select 1 from restaurant_bills
           where session_id = $1 and status = 'open' and finalized_at is null
         ) as has_open`,
      [sessionId],
    )).rows[0];
    if (settled?.has_open) throw new Error("bill_not_finalized");
    await client.query(settled?.has_final ? "select restaurant_close_paid($1)" : "select restaurant_close_unpaid($1)", [sessionId]);
    return { ok: true };
  }
  if (action === "resetDemo") {
    if (process.env.RESTAURANT_AUTH_MODE === "supabase") throw new Error("demo_reset_local_only");
    const allowed = (await client.query(
      `select exists (
         select 1 from restaurant_staff_grants g
         where lower(g.email) = lower($1)
           and g.branch_id = $2
           and g.role in ('manager', 'administrator')
           and g.revoked_at is null
       ) as ok`,
      [email, grant.branch_id],
    )).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const admin = await adminPool.connect();
    try {
      await admin.query("begin");
      const branch = grant.branch_id;
      await admin.query(
        `delete from restaurant_payments
         where bill_id in (
           select b.id from restaurant_bills b
           join restaurant_sessions s on s.id = b.session_id
           where s.branch_id = $1
         )`,
        [branch],
      );
      await admin.query(
        `delete from restaurant_adjustments where branch_id = $1`,
        [branch],
      );
      await admin.query(
        `delete from restaurant_order_items
         where order_id in (
           select o.id from restaurant_orders o where o.branch_id = $1
         )`,
        [branch],
      );
      await admin.query(`delete from restaurant_orders where branch_id = $1`, [branch]);
      await admin.query(
        `delete from restaurant_bills
         where session_id in (
           select id from restaurant_sessions where branch_id = $1
         )`,
        [branch],
      );
      await admin.query(
        `delete from restaurant_session_tables
         where session_id in (
           select id from restaurant_sessions where branch_id = $1
         )`,
        [branch],
      );
      await admin.query(
        `delete from restaurant_guest_baskets
         where access_id in (
           select id from restaurant_guest_access where branch_id = $1
         )`,
        [branch],
      );
      await admin.query(
        `delete from restaurant_guest_submissions
         where access_id in (
           select id from restaurant_guest_access where branch_id = $1
         )`,
        [branch],
      );
      await admin.query(`delete from restaurant_guest_access where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_sessions where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_waitlist where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_reservations where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_guests where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_shifts where branch_id = $1`, [branch]);
      await admin.query(`delete from restaurant_audit_events where branch_id = $1`, [branch]);
      await admin.query(`update restaurant_tables set hold = null where branch_id = $1`, [branch]);
      if (branch === "khobar") {
        await ensureKhobarTables(admin);
      }
      await admin.query(
        `insert into restaurant_stations (branch_id, code, name, active) values
           ($1, 'kitchen', 'Kitchen', true),
           ($1, 'bar', 'Bar', true),
           ($1, 'grill', 'Grill', true)
         on conflict (branch_id, code) do update
           set name = excluded.name, active = true`,
        [branch],
      );
      const kitchenStation = (await admin.query(
        "select id from restaurant_stations where branch_id = $1 and code = 'kitchen'",
        [branch],
      )).rows[0];
      const grillStation = (await admin.query(
        "select id from restaurant_stations where branch_id = $1 and code = 'grill'",
        [branch],
      )).rows[0];
      const barStation = (await admin.query(
        "select id from restaurant_stations where branch_id = $1 and code = 'bar'",
        [branch],
      )).rows[0];
      // Seed routes for frequent NAC catalogue items used in the management demonstration.
      const demoRoutes = [
        ["cd773179-5772-4539-97bd-c4790a0f5908", kitchenStation.id], // Olives
        ["7b879a69-8d4d-4853-8bea-544266c9cf61", grillStation.id], // 2 Eggs Any Style
        ["93fcdeaa-cd8e-4ec5-b438-31dca47a9087", grillStation.id], // Scrambled Eggs
        ["650d0fc2-778d-40ab-8830-71b0271b06d5", kitchenStation.id], // King Prawn Rendang
        ["a6070000-0000-4000-8000-000000000006", kitchenStation.id], // Brownie dessert
      ];
      for (const [catalogueItemId, stationId] of demoRoutes) {
        await admin.query(
          `insert into restaurant_item_stations (branch_id, catalogue_item_id, station_id)
           values ($1, $2, $3)
           on conflict (branch_id, catalogue_item_id) do update set station_id = excluded.station_id`,
          [branch, catalogueItemId, stationId],
        );
      }
      if (barStation?.id) {
        // Keep bar available for manager routing demos without forcing drink catalogue ids.
      }
      await admin.query("commit");
    } catch (error) {
      await admin.query("rollback");
      throw error;
    } finally {
      admin.release();
    }
    return { ok: true, demoReset: true, paymentCaptured: false, production: false };
  }
  if (action === "setRestaurantPilot") {
    if (!ownerAuthorized(email, OWNER_EMAILS)) throw new Error("owner_required");
    const saved = (await client.query(
      "select restaurant_pilot_enabled, guest_ordering_enabled, guest_payments_enabled from restaurant_set_pilot_mode($1, $2)",
      [payload?.branchId, payload?.enabled === true],
    )).rows[0];
    return { ok: true, ...saved, paymentCaptured: false };
  }
  if (action === "setOwnerControls") {
    if (!ownerAuthorized(email, OWNER_EMAILS)) throw new Error("owner_required");
    const saved = (await client.query(
      "select guest_ordering_enabled, guest_payments_enabled from restaurant_set_owner_controls($1, $2, $3)",
      [payload?.branchId, payload?.guestOrdering === true, payload?.guestPayments === true],
    )).rows[0];
    return { ok: true, ...saved };
  }
  if (action === "issueGuestAccess") {
    const allowed = (await client.query("select public.restaurant_can($1, 'service_write') as ok", [grant.branch_id])).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const session = (await client.query(
      "select id, table_id, branch_id, status from restaurant_sessions where id = $1",
      [payload?.sessionId],
    )).rows[0];
    if (!session || session.status !== "open" || session.branch_id !== grant.branch_id) throw new Error("session_not_open");
    const accessId = randomUUID();
    const issued = issueGuestToken({
      sessionId: session.id,
      tableId: session.table_id,
      branchId: session.branch_id,
      accessId,
    });
    await client.query(
      `insert into restaurant_guest_access (id, branch_id, session_id, table_id, label, token_hash, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [accessId, session.branch_id, session.id, session.table_id, String(payload?.label || "Guest").slice(0, 40), hashToken(issued.token), issued.expiresAt],
    );
    return { ok: true, accessId, token: issued.token, expiresAt: issued.expiresAt, mode: GUEST_ORDER_MODE, paymentCaptured: false };
  }
  if (action === "revokeGuestAccess") {
    const allowed = (await client.query("select public.restaurant_can($1, 'service_write') as ok", [grant.branch_id])).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const updated = await client.query(
      "update restaurant_guest_access set revoked_at = now() where id = $1 and branch_id = $2 and revoked_at is null",
      [payload?.id, grant.branch_id],
    );
    if (!updated.rowCount) throw new Error("guest_access_invalid");
    return { ok: true };
  }
  if (action === "confirmGuestOrder" || action === "rejectGuestOrder") {
    const allowed = (await client.query("select public.restaurant_can($1, 'service_write') as ok", [grant.branch_id])).rows[0].ok;
    if (!allowed) throw new Error("role_forbidden");
    const access = (await client.query(
      "select id, session_id, branch_id from restaurant_guest_access where id = $1 and branch_id = $2 and revoked_at is null",
      [payload?.id, grant.branch_id],
    )).rows[0];
    if (!access) throw new Error("guest_access_invalid");
    if (action === "rejectGuestOrder") {
      await client.query(
        "update restaurant_guest_baskets set status = 'rejected' where access_id = $1 and status = 'pending_staff'",
        [access.id],
      );
      return { ok: true, paymentCaptured: false };
    }
    const order = (await client.query("select id from restaurant_orders where session_id = $1 limit 1", [access.session_id])).rows[0];
    if (!order) throw new Error("order_not_found");
    const lines = (await client.query(
      "select id, item_id, item_name, quantity, modifier_ids, note from restaurant_guest_baskets where access_id = $1 and status = 'pending_staff'",
      [access.id],
    )).rows;
    for (const line of lines) {
      const known = menuItem(line.item_id);
      if (!known) throw new Error("item_not_in_menu");
      const requestedIds = Array.isArray(line.modifier_ids) ? line.modifier_ids.map(String) : [];
      const preparationId = requestedIds.find((id) => EGG_PREPARATIONS.some((option) => option.id === id)) || "";
      const modifierIds = requestedIds.filter((id) => !EGG_PREPARATIONS.some((option) => option.id === id));
      const checked = validateOrderLine({
        item: known,
        preparationId,
        modifierIds,
        allowedAddonIds: addonIdsByItem.get(String(known.id)) || new Set(),
        addonById,
        branchId: grant.branch_id,
      });
      if (!checked.ok) throw new Error(checked.reason);
      await submitPricedItem(client, {
        orderId: order.id,
        known,
        quantity: Number(line.quantity),
        checked,
        note: line.note,
        allergy: null,
        clientKey: `guest:${line.id}`,
        branchId: grant.branch_id,
      });
      await client.query("update restaurant_guest_baskets set status = 'confirmed' where id = $1", [line.id]);
    }
    return { ok: true, confirmed: lines.length, paymentCaptured: false };
  }
  throw new Error("action_not_in_development_api");
}

export async function handleNodeRequest(req, res) {
  res.started = res.started || Date.now();
  if (!res.defer) res.defer = () => {};
  res.reqOrigin = browserOrigin(req.headers.origin);
  if (req.method === "OPTIONS") {
    send(res, 204, {});
    return;
  }
  const url = new URL(req.url, "http://127.0.0.1");
  const body = await new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (Buffer.concat(chunks).length > 100000) {
        resolve({ __invalidJson: true, __tooLarge: true });
        return;
      }
      if (!text) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve({ __invalidJson: true });
      }
    });
  });
  if (body?.__invalidJson) {
    send(res, body.__tooLarge ? 413 : 400, { ok: false, reason: body.__tooLarge ? "payload_too_large" : "invalid_json" });
    return;
  }
  let staffSession = null;
  try {
    const requestId = req.headers["x-request-id"] || randomBytes(8).toString("hex");
    res.setHeader("x-request-id", requestId);
    const started = Date.now();
    res.started = started;
    res.on("finish", () => {
      if (url.pathname === "/events") return;
      const ms = Date.now() - started;
      process.stdout.write(`${JSON.stringify({
        requestId,
        method: req.method,
        path: url.pathname,
        status: res.statusCode,
        ms,
        usageKind: res.usageKind || "other",
      })}\n`);
    });
    if (url.pathname === "/pilot-status") {
      let restaurantPilot = false;
      let guestOrdering = false;
      let guestPayments = false;
      try {
        const rows = (await appPool.query(
          "select restaurant_pilot_enabled, guest_ordering_enabled, guest_payments_enabled from restaurant_owner_switch_summary()",
        )).rows;
        restaurantPilot = rows.some((row) => row.restaurant_pilot_enabled === true);
        guestOrdering = rows.some((row) => row.guest_ordering_enabled === true);
        guestPayments = rows.some((row) => row.guest_payments_enabled === true);
      } catch {
        restaurantPilot = false;
        guestOrdering = false;
        guestPayments = false;
      }
      send(res, 200, { ok: true, restaurantPilot, guestOrdering, guestPayments, paymentCaptured: false, mode: "test" });
      return;
    }
    if (url.pathname === "/health") {
      const ping = await appPool.query("select 1 as ok");
      send(res, 200, publicHealthBody({
        databaseUp: ping.rows[0].ok === 1,
        authMode: process.env.RESTAURANT_AUTH_MODE,
        demo: localDemoBypass(),
      }));
      return;
    }
    if (process.env.RESTAURANT_AUTH_MODE === "supabase" && (url.pathname === "/login" || url.pathname.startsWith("/passkey/"))) {
      send(res, 403, { ok: false, reason: "dev_auth_disabled" });
      return;
    }
    if (url.pathname === "/demo-session" && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "demo_session_local_only" });
        return;
      }
      const account = localDemoAccountByEmail(body.email, body.role);
      if (!account) {
        send(res, 403, { ok: false, reason: "demo_account_unknown" });
        return;
      }
      const issued = await issueStaffSession(account.email, account.role, account.branchId);
      if (!issued) {
        send(res, 403, { ok: false, reason: "branch_forbidden" });
        return;
      }
      send(res, 200, issued);
      return;
    }
    if (url.pathname === "/service/pin/pad" && req.method === "POST") {
      if (!stagingPinRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_unavailable" });
        return;
      }
      let lookup = "";
      try {
        lookup = pinLookup(body.pin);
      } catch {
        send(res, 401, { ok: false, reason: "pin_rejected" });
        return;
      }
      const deviceHash = createHash("sha256").update(String(body.deviceSecret || "")).digest("hex");
      const deviceKey = `device:${deviceHash.slice(0, 16)}`;
      const token = randomBytes(24).toString("hex");
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + SERVICE_SESSION_MS).toISOString();
      let opened = null;
      try {
        opened = (await appPool.query(
          "select public.restaurant_accept_pin_pad($1, $2, $3, $4::timestamptz, $5) as session",
          [deviceHash, lookup, tokenHash, expiresAt, deviceKey],
        )).rows[0]?.session || null;
      } catch (error) {
        if (error?.code !== "42883") throw error;
      }
      if (opened) {
        send(res, opened.ok ? 200 : 401, opened.ok
          ? { ok: true, token, audience: "service", role: opened.role, branchId: opened.branchId, employeeId: opened.employeeId, mfaVerified: false, expiresAt: opened.expiresAt }
          : { ok: false, reason: opened.reason });
        return;
      }
      const branchId = (await appPool.query(
        "select branch_id from restaurant_lookup_service_device($1)",
        [deviceHash],
      )).rows[0]?.branch_id;
      if (!branchId) {
        send(res, 401, { ok: false, reason: "device_forbidden" });
        return;
      }
      const result = await withGuestBranch(branchId, (client) => loginWithDevicePin(
        (sql, params) => client.query(sql, params),
        { pin: body.pin, deviceSecret: body.deviceSecret },
      ));
      if (result.ok && result.audit) {
        await withGuestBranch(branchId, (client) => client.query(
          "insert into restaurant_auth_audit (branch_id, employee_id, event) values ($1, $2, $3)",
          [result.audit.branchId, result.audit.employeeId, result.audit.event],
        )).catch(() => {});
      }
      send(res, result.ok ? 200 : 401, result.ok
        ? { ok: true, token: result.token, audience: result.audience, role: result.role, branchId: result.branchId, employeeId: result.employeeId, mfaVerified: false, expiresAt: result.expiresAt }
        : { ok: false, reason: result.reason });
      return;
    }
    if (url.pathname === "/service/pin/bind" && req.method === "POST") {
      if (!stagingPinRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_unavailable" });
        return;
      }
      const result = await withGuestBranch("khobar", (client) => bindDeviceWithManagerPin(
        (sql, params) => client.query(sql, params),
        { pin: body.managerPin || body.pin, attemptKey: body.attemptKey, branchId: "khobar" },
      ));
      send(res, result.ok ? 200 : 401, result.ok
        ? { ok: true, deviceSecret: result.deviceSecret, branchId: result.branchId }
        : { ok: false, reason: result.reason });
      return;
    }
    if (url.pathname === "/service/pin/sync" && req.method === "POST") {
      if (!stagingPinRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_unavailable" });
        return;
      }
      if (!body.deviceSecret) {
        send(res, 401, { ok: false, reason: "device_forbidden" });
        return;
      }
      const branchId = (await appPool.query(
        "select branch_id from restaurant_lookup_service_device($1)",
        [createHash("sha256").update(String(body.deviceSecret || "")).digest("hex")],
      )).rows[0]?.branch_id;
      if (!branchId) {
        send(res, 401, { ok: false, reason: "device_forbidden" });
        return;
      }
      const result = await withGuestBranch(branchId, (client) => syncServiceStaff(
        (sql, params) => client.query(sql, params),
        { deviceSecret: body.deviceSecret },
      ));
      send(res, result.ok ? 200 : 401, result.ok
        ? { ok: true, branchId: result.branchId, users: result.users }
        : { ok: false, reason: result.reason });
      return;
    }
    if (url.pathname === "/service/pin/login" && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_local_only" });
        return;
      }
      const result = await withGuestBranch(String(body.branchId || ""), (client) => loginWithServicePin(
        (sql, params) => client.query(sql, params),
        body,
      ));
      if (result.audit) {
        await withGuestBranch(String(body.branchId || ""), (client) => client.query(
          "insert into restaurant_auth_audit (branch_id, employee_id, event) values ($1, $2, $3)",
          [result.audit.branchId, result.audit.employeeId, result.audit.event],
        )).catch(() => {});
      }
      send(res, result.ok ? 200 : 401, result.ok
        ? { ok: true, token: result.token, audience: result.audience, role: result.role, branchId: result.branchId, employeeId: result.employeeId, mfaVerified: false, expiresAt: result.expiresAt }
        : { ok: false, reason: result.reason });
      return;
    }
    if (url.pathname === "/service/pin/revoke" && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_local_only" });
        return;
      }
      const result = await revokeServiceSession((sql, params) => appPool.query(sql, params), body.token);
      send(res, result.ok ? 200 : 401, { ok: result.ok, reason: result.reason });
      return;
    }
    if ((url.pathname === "/service/device/register" || url.pathname === "/service/pin/enroll") && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "pin_login_local_only" });
        return;
      }
      const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
      const session = await loadSession(token, req.headers);
      const manager = session && (session.role === "manager" || session.role === "administrator");
      if (!session || session.audience === "service" || !manager) {
        send(res, 403, { ok: false, reason: "management_session_required" });
        return;
      }
      const result = await withGuestBranch(session.branchId, async (client) => {
        await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
        const query = (sql, params) => client.query(sql, params);
        if (url.pathname === "/service/device/register") {
          return registerServiceDevice(query, { branchId: session.branchId, label: body.label });
        }
        return enrollServicePin(query, {
          employeeId: body.employeeId,
          role: body.role,
          pin: body.pin,
          branchId: session.branchId,
        });
      });
      send(res, 200, result);
      return;
    }
    if (url.pathname === "/management/session" && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "management_login_local_only" });
        return;
      }
      const secret = process.env.LOCAL_JWT_SECRET || "";
      if (!secret) {
        send(res, 403, { ok: false, reason: "management_verifier_not_configured" });
        return;
      }
      const decision = decideManagementLogin({
        passwordAccepted: body.password === devPassword,
        mfaCode: body.mfaCode,
        mfaSecret: process.env.LOCAL_MANAGEMENT_MFA_SECRET || "",
        email: body.email,
        branchId: body.branchId,
      });
      if (!decision.ok) {
        send(res, 401, { ok: false, reason: decision.reason });
        return;
      }
      const email = String(body.email || "").trim().toLowerCase();
      const grants = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [email, null])).rows;
      const selected = selectStaffGrant(grants, body.branchId);
      if (!selected.ok) {
        send(res, 403, { ok: false, reason: selected.reason || "branch_forbidden" });
        return;
      }
      const accessToken = signManagementJwt({
        email,
        secret,
        kid: "local-1",
        issuer: LOCAL_MANAGEMENT_ISSUER,
        audience: MANAGEMENT_AUDIENCE,
        aal: "aal2",
      });
      send(res, 200, {
        ok: true,
        access_token: accessToken,
        expires_at: Math.floor(Date.now() / 1000) + 900,
        token_type: "bearer",
        user: { email, id: email },
        branchId: selected.branchId,
      });
      return;
    }
    if (url.pathname === "/management/login" && req.method === "POST") {
      if (!demoSessionRequestAllowed(req)) {
        send(res, 403, { ok: false, reason: "management_login_local_only" });
        return;
      }
      const decision = decideManagementLogin({
        passwordAccepted: body.password === devPassword,
        mfaCode: body.mfaCode,
        mfaSecret: process.env.LOCAL_MANAGEMENT_MFA_SECRET || "",
        email: body.email,
        branchId: body.branchId,
      });
      send(res, decision.ok ? 200 : 401, { ok: decision.ok, reason: decision.reason, audience: decision.audience || null, mfaVerified: decision.mfaVerified === true });
      return;
    }
    if (url.pathname === "/login" && req.method === "POST") {
      if (!devFixtureAllowed(process.env)) {
        send(res, 403, { ok: false, reason: "mfa_required" });
        return;
      }
      if (passwordLoginLimited(loginAttempts, body.email)) {
        send(res, 429, { ok: false, reason: "rate_limited" });
        return;
      }
      if (!String(body.password || "").length) {
        send(res, 401, { ok: false, reason: "password_required" });
        return;
      }
      if (body.password !== devPassword) {
        send(res, 401, { ok: false, reason: "sign_in_failed" });
        return;
      }
      const rows = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [body.email, body.role || null])).rows;
      const selected = selectStaffGrant(rows, body.branchId);
      if (!selected.ok) {
        send(res, 403, { ok: false, reason: selected.reason || "branch_forbidden" });
        return;
      }
      const issued = await issueStaffSession(body.email, selected.role, selected.branchId);
      if (!issued) {
        send(res, 403, { ok: false, reason: "branch_forbidden" });
        return;
      }
      send(res, 200, issued);
      return;
    }
    if (url.pathname === "/passkey/login/options" && req.method === "POST") {
      const email = String(body.email || "").toLowerCase();
      const credentials = (await appPool.query(
        "select credential_id from restaurant_passkeys where lower(email) = lower($1) and revoked_at is null",
        [email],
      )).rows;
      if (!credentials.length) {
        send(res, 404, { ok: false, reason: "passkey_not_registered" });
        return;
      }
      const options = await authenticationOptions(email, credentials.map((row) => row.credential_id));
      send(res, 200, options);
      return;
    }
    if (url.pathname === "/passkey/login/verify" && req.method === "POST") {
      const email = String(body.email || "").toLowerCase();
      const credential = (await appPool.query(
        "select credential_id, public_key, counter from restaurant_passkeys where credential_id = $1 and lower(email) = lower($2) and revoked_at is null",
        [body.response?.id, email],
      )).rows[0];
      if (!credential) {
        send(res, 401, { ok: false, reason: "passkey_not_registered" });
        return;
      }
      const nextCounter = await verifyAuthentication(email, body.response, credential);
      await appPool.query("update restaurant_passkeys set counter = $2 where credential_id = $1", [credential.credential_id, nextCounter]);
      const rows = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [email, body.role || null])).rows;
      const selected = selectStaffGrant(rows, body.branchId);
      if (!selected.ok) {
        send(res, 403, { ok: false, reason: selected.reason || "branch_forbidden" });
        return;
      }
      const issued = await issueStaffSession(email, selected.role, selected.branchId);
      if (!issued) {
        send(res, 403, { ok: false, reason: "branch_forbidden" });
        return;
      }
      send(res, 200, issued);
      return;
    }
    if (url.pathname.startsWith("/guest/") && req.method === "POST") {
      if (await handleGuest(res, url.pathname, body, req)) return;
    }
    const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
    let session = await loadSession(token, req.headers);
    staffSession = session;
    if (session?.error) {
      send(res, session.error === "rate_limited" ? 429 : 403, { ok: false, reason: session.error, paymentCaptured: false });
      return;
    }
    if (!session) {
      send(res, 401, { ok: false, reason: "sign_in_required" });
      return;
    }
    if (url.pathname === "/service/realtime" && req.method === "GET") {
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().split(":")[0];
      if (!pinPadHostAllowed(host)) {
        send(res, 404, { ok: false, reason: "not_found" });
        return;
      }
      const configured = String(process.env.RESTAURANT_STAGING_SUPABASE_URL || "").trim();
      const anonKey = String(process.env.RESTAURANT_STAGING_SUPABASE_ANON_KEY || "").trim();
      const target = assertStagingSupabaseUrl(configured);
      if (!target.ok || !anonKey) {
        send(res, 200, { ok: false, reason: "realtime_unconfigured" });
        return;
      }
      send(res, 200, { ok: true, url: configured, anonKey });
      return;
    }
    const ownerControl = url.pathname === "/act" && (body.action === "setRestaurantPilot" || body.action === "setOwnerControls");
    const sessionRevoke = url.pathname === "/act" && body.action === "revokeSession";
    if (url.pathname !== "/logout" && !sessionRevoke && !ownerControl && !localDemoBypass()) {
      const pilot = await readOwnerSettings(session.branchId);
      if (!pilot.ok) {
        send(res, 503, { ok: false, reason: "service_unavailable", paymentCaptured: false });
        return;
      }
      if (pilot.row?.restaurant_pilot_enabled !== true) {
        send(res, 403, { ok: false, reason: "pilot_disabled", paymentCaptured: false });
        return;
      }
    }
    if ((url.pathname === "/passkey/register/options" || url.pathname === "/passkey/register/verify") && req.method === "POST") {
      if (session.audience !== "management" || session.mfaVerified !== true) {
        send(res, 403, { ok: false, reason: "management_session_required" });
        return;
      }
    }
    if (url.pathname === "/passkey/register/options" && req.method === "POST") {
      const credentials = (await appPool.query(
        "select credential_id from restaurant_passkeys where lower(email) = lower($1) and revoked_at is null",
        [session.email],
      )).rows;
      const options = await registrationOptions(session.email, credentials.map((row) => row.credential_id));
      send(res, 200, options);
      return;
    }
    if (url.pathname === "/passkey/register/verify" && req.method === "POST") {
      const credential = await verifyRegistration(session.email, body.response);
      await appPool.query(
        `insert into restaurant_passkeys (credential_id, email, public_key, counter)
         values ($1, $2, $3, $4)
         on conflict (credential_id) do nothing`,
        [credential.id, session.email, Buffer.from(credential.publicKey), credential.counter],
      );
      send(res, 200, { ok: true, stored: "public_key_only" });
      return;
    }
    if (url.pathname === "/events" && req.method === "GET") {
      if (process.env.RESTAURANT_AUTH_MODE === "supabase") {
        send(res, 200, { ok: true, mode: "poll", realtime: "poll" });
        return;
      }
      const streamHeaders = apiSecurityHeaders(res.reqOrigin);
      res.writeHead(200, {
        ...streamHeaders,
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(": connected\n\n");
      const sub = {
        branchId: session.branchId,
        res,
        closed: false,
        cleanup: () => {},
      };
      sub.cleanup = () => {
        if (sub.closed) return;
        sub.closed = true;
        res.removeListener?.("close", sub.cleanup);
        res.removeListener?.("error", sub.cleanup);
        req.socket?.removeListener?.("close", sub.cleanup);
        dropSseSubscriber(sub);
      };
      sseSubscribers.add(sub);
      res.once?.("close", sub.cleanup);
      res.once?.("error", sub.cleanup);
      req.socket?.once?.("close", sub.cleanup);
      if (req.destroyed || res.destroyed || res.writableEnded) {
        sub.cleanup();
        return;
      }
      try {
        await ensureSseListener();
      } catch {
        sub.cleanup();
        res.end();
        return;
      }
      if (sub.closed || req.destroyed || res.destroyed || res.writableEnded) {
        sub.cleanup();
        return;
      }
      return;
    }
    if (url.pathname === "/logout" && req.method === "POST") {
      await revokeCurrentDevSession(appPool, hashToken(token));
      send(res, 200, { ok: true });
      return;
    }
    if (url.pathname === "/act" && body.action === "revokeSession" && req.method === "POST") {
      const revoked = await revokeCurrentDevSession(appPool, hashToken(token));
      send(res, revoked.ok ? 200 : 403, revoked);
      return;
    }
    if (url.pathname === "/evidence") {
      if (req.method !== "GET") {
        send(res, 405, { ok: false, reason: "method_not_allowed", writable: false });
        return;
      }
      const access = evidenceAccess({ ...session, tenantId: session.tenantId || null });
      if (!access.ok) {
        send(res, 403, access);
        return;
      }
      const evidence = await withStaff(session.email, session.branchId, (client) => (
        readRestaurantEvidence((sql, params) => client.query(sql, params), { ...session, tenantId: session.tenantId || null })
      ), { notify: false });
      const requested = evidenceQuery(url);
      if (!requested) {
        send(res, 200, evidence);
        return;
      }
      const page = filterEvidence(evidence.events, requested);
      if (!page.ok) {
        send(res, 400, { ok: false, reason: page.reason, writable: false, writes: 0 });
        return;
      }
      send(res, 200, { ...evidence, events: page.events, page: page.page });
      return;
    }
    if (url.pathname === "/state") {
      const revisionParam = url.searchParams.get("revision");
      const known = revisionParam == null || revisionParam === "" ? NaN : Number(revisionParam);
      if (Number.isInteger(known)) {
        const current = await withStaff(session.email, session.branchId, async (client) => (
          (await client.query("select count(*)::int as revision from restaurant_audit_events where branch_id = $1", [session.branchId])).rows[0].revision
        ), { notify: false });
        if (current === known) {
          res.usageKind = "unchanged";
          send(res, 200, { ok: true, unchanged: true, revision: current, role: session.role, email: session.email, audience: session.audience, mfaVerified: session.mfaVerified === true, sync: "revision" });
          return;
        }
      }
      const started = Date.now();
      const data = await withStaff(session.email, session.branchId, (client) => snapshot(client, session.branchId));
      res.usageKind = "snapshot";
      send(res, 200, { ...data, role: session.role, email: session.email, audience: session.audience, mfaVerified: session.mfaVerified === true, syncMs: Date.now() - started });
      return;
    }
    if (url.pathname === "/connected/intelligence" && req.method === "GET") {
      send(res, 200, session.audience === "service"
        ? { ok: true, available: false, itemIds: [], pairings: [], autoAdd: false }
        : { ok: true, available: false });
      return;
    }
    if (url.pathname.startsWith("/connected/") && req.method === "POST") {
      const result = await withStaff(session.email, session.branchId, async (client) => {
        if (url.pathname === "/connected/inbox") return inbox(client, session);
        if (url.pathname === "/connected/ack") return acknowledge(client, session, body.id);
        if (url.pathname === "/connected/read") return markRead(client, session);
        if (url.pathname === "/connected/tasks") return createTask(client, session, body);
        if (url.pathname === "/connected/tasks/transition") return changeTask(client, session, body);
        if (url.pathname === "/connected/sections") return saveSection(client, session, body);
        if (url.pathname === "/connected/signal") return signal(client, session, body);
        if (url.pathname === "/connected/qr") return qrAdmin(client, session, body, body.pageOrigin);
        if (url.pathname === "/connected/intelligence") {
          if (session.audience === "service" && (body.action === "favorites" || body.action === "pairings")) {
            return { ok: true, itemIds: [], pairings: [], autoAdd: false };
          }
          if (body.action === "evaluate") return evaluateService(client, session);
          if (body.action === "savePolicy") return savePolicy(client, session, body);
          if (body.action === "reassign") return reassignAlert(client, session, body);
          if (body.action === "timeline") return sessionTimeline(client, session, body.sessionId);
          if (body.action === "performance") return servicePerformance(client, session);
          if (body.action === "health") return serviceHealth(client, session);
          if (body.action === "pauseMonitor" || body.action === "resumeMonitor" || body.action === "setMonitorInterval" || body.action === "monitor") {
            return monitorControl(client, session, body);
          }
          if (body.action === "setAutoClean") return setAutoClean(client, session, body.enabled === true);
          if (body.action === "saveChecklistTemplate") return saveChecklistTemplate(client, session, body);
          if (body.action === "setChecklistActive") return setChecklistActive(client, session, body);
          if (body.action === "listChecklists") return listChecklists(client, session);
          if (body.action === "completeChecklistItem") return completeChecklistItem(client, session, body);
          if (body.action === "verifyChecklist") return verifyChecklist(client, session, body);
          if (body.action === "createHandover") return createHandover(client, session, body);
          if (body.action === "acknowledgeHandover") return acknowledgeHandover(client, session, body);
          if (body.action === "listHandovers") return listHandovers(client, session);
          if (body.action === "registerPush") return registerPush(client, session, body);
          if (body.action === "revokePush") return revokePush(client, session, body);
          if (body.action === "queuePush") return queuePushAttempt(client, session, body);
          const secured = await handleSecurityAction(client, session, body);
          if (secured) return secured;
          const phase2 = await handlePhase2(client, session, body);
          if (phase2) return phase2;
          const phase3 = await handlePhase3(client, session, body);
          if (phase3) return phase3;
          const phase4 = await handlePhase4(client, session, body);
          if (phase4) return phase4;
          const phase5 = await handlePhase5(client, session, body);
          if (phase5) return phase5;
          if (body.action === "flags") {
            let overrides = {};
            try {
              const rows = (await client.query(
                "select key, enabled from restaurant_feature_flags where branch_id = $1",
                [session.branchId],
              )).rows;
              overrides = Object.fromEntries(rows.map((row) => [row.key, row.enabled]));
            } catch {
              overrides = {};
            }
            return {
              ok: true,
              branchId: session.branchId,
              flags: FEATURE_FLAGS.map((flag) => ({
                key: flag.key,
                label: flag.label,
                productionDefault: flag.productionDefault,
                enabled: flagEnabled(flag.key, Object.prototype.hasOwnProperty.call(overrides, flag.key) ? overrides[flag.key] : null),
                source: Object.prototype.hasOwnProperty.call(overrides, flag.key) ? "branch_override" : "production_default",
              })),
            };
          }
          return { ok: false, reason: "not_found" };
        }
        return { ok: false, reason: "not_found" };
      });
      const serviceRead = session.audience === "service"
        && ["favorites", "pairings", "reservationBoard", "health", "performance", "evaluate", "flags", "monitor", "timeline"].includes(body.action);
      if (serviceRead && result?.ok === false) {
        send(res, 200, { ok: true, itemIds: [], pairings: [], available: false });
        return;
      }
      send(res, result?.ok === false ? 403 : 200, result);
      return;
    }
    if (url.pathname === "/act" && req.method === "POST") {
      const needsManagerPin = body.action === "voidItem" || body.action === "discountBill" || body.action === "recordRefund";
      const actorIsManager = session.role === "manager" || session.role === "administrator";
      if (needsManagerPin && !actorIsManager) {
        const managerPin = body.payload?.managerPin;
        const managerDevice = body.payload?.deviceSecret;
        if (body.payload && typeof body.payload === "object") {
          delete body.payload.managerPin;
          delete body.payload.deviceSecret;
        }
        const approved = managerPin && managerDevice
          ? await withGuestBranch(session.branchId, (client) => verifyManagerPin(
            (sql, params) => client.query(sql, params),
            { pin: managerPin, deviceSecret: managerDevice, branchId: session.branchId },
          ))
          : { ok: false, reason: "manager_pin_required" };
        if (!approved.ok) {
          send(res, 403, { ok: false, reason: approved.reason || "manager_pin_required" });
          return;
        }
        session = {
          ...session,
          managerApproved: true,
          email: approved.employeeId,
          role: approved.role,
        };
      } else if (body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)) {
        delete body.payload.managerPin;
        delete body.payload.deviceSecret;
      }
      const quietWrite = new Set(["pay", "settleSimulatedCheck", "recordSimulatedPayment", "openBill", "openWalkIn", "sendItems", "stockBoard", "addItem"]);
      const authMs = Math.max(0, Date.now() - (res.started || Date.now()));
      const result = await withStaff(session.email, session.branchId, async (client) => {
        const revisionFree = body.action === "pay"
          || body.action === "settleSimulatedCheck"
          || body.action === "recordSimulatedPayment"
          || body.action === "openBill"
          || body.action === "openWalkIn"
          || body.action === "setKitchenStatus"
          || body.action === "markServed"
          || body.action === "sendItems"
          || body.action === "addItem"
          || body.action === "stockBoard"
          || body.action === "discountBill"
          || body.action === "voidItem"
          || body.action === "recordRefund"
          || body.action === "reserve"
          || body.action === "seatParty"
          || body.action === "markArrived";
        let current = null;
        if (!revisionFree && body.expectedRevision != null) {
          current = (await client.query(
            "select count(*)::int as revision from restaurant_audit_events where branch_id = $1",
            [session.branchId],
          )).rows[0].revision;
          if (Number(body.expectedRevision) !== current) return { ok: false, reason: "service_conflict" };
        }
        const acted = await act(client, session.email, body.action, body.payload, session.branchId, session.role, session);
        if (!actionNeedsFullSnapshot(body.action) && acted?.ok !== false) {
          const revision = (await client.query(
            "select count(*)::int as revision from restaurant_audit_events where branch_id = $1",
            [session.branchId],
          )).rows[0].revision;
          return { ...acted, revision };
        }
        const next = await snapshot(client, session.branchId);
        return { ...next, ...acted, state: next.state, revision: next.revision };
      }, {
        notify: !quietWrite.has(body.action),
        tenantId: session.tenantId || "",
        broadcast: ["openWalkIn", "addItem", "sendItems", "setKitchenStatus", "seatParty", "recordSimulatedPayment", "settleSimulatedCheck"].includes(body.action),
      });
      const publishes = body.action === "seatParty"
        || body.action === "markLeft"
        || body.action === "setTableHold"
        || body.action === "finalizeBill"
        || body.action === "recordSimulatedPayment"
        || (body.action === "setKitchenStatus" && body.payload?.[1] === "ready");
      const consume = Array.isArray(result?.consume) ? result.consume : [];
      if (result && typeof result === "object") delete result.consume;
      if (result?.ok !== false && publishes) {
        res.defer?.(() => withStaff(session.email, session.branchId, async (client) => {
          await publishFromAction(client, session, body.action, body.payload, result);
          return { ok: true };
        }, { notify: false }).catch(() => {}));
      }
      if (result?.ok !== false && consume.length) {
        const ids = consume.slice();
        const branchId = session.branchId;
        const status = body.action === "markServed" ? "served" : body.payload?.[1];
        res.defer?.(() => withStaff(session.email, branchId, async (client) => {
          for (const itemId of ids) {
            await postKitchenConsumption(client, itemId, status, branchId);
          }
          return { ok: true };
        }, { notify: false }).catch(() => {}));
      }
      if (result?.ok && result?.timing?.broadcastMs == null) {
        // After commit, invalidate only. Keep floor documents off the public topic.
        const patch = serviceChangePatch(body.action, result.patch);
        if (patch) await broadcastServicePatch(session.branchId, patch);
      }
      if (result?.timing) {
        result.timing.authMs = authMs;
        result.timing.serverMs = Math.max(0, Date.now() - (res.started || Date.now()));
      }
      send(res, result.ok === false ? 409 : 200, result);
      return;
    }
    send(res, 404, { ok: false, reason: "not_found" });
  } catch (error) {
    const reason = reasonFrom(error);
    const financial = body?.action === "recordSimulatedPayment" || body?.action === "settleSimulatedCheck" || body?.action === "recordRefund" || body?.action === "recordDrawer";
    if (financial && staffSession && paymentRejectionAudited(reason)) {
      const payload = body.payload || {};
      const amount = payload.amount == null ? "" : ` Amount ${payload.amount} SAR.`;
      const entityId = String(payload.billId || payload.sessionId || "unknown").slice(0, 120);
      const auditReason = `Rejected simulated ${body.action}.${amount} Reason ${reason}.`.slice(0, 400);
      try {
        await withStaff(staffSession.email, staffSession.branchId, async (client) => {
          const recent = (await client.query(
            `select 1 from restaurant_incidents
             where branch_id = $1 and kind = 'payment_rejected' and entity_id = $2 and reason = $3
               and created_at > now() - interval '2 minutes'`,
            [staffSession.branchId, entityId, auditReason],
          )).rows[0];
          if (recent) return { ok: true, duplicate: true };
          await client.query(
            "select restaurant_record_incident($1, 'payment_rejected', 'bill', $2, $3, $4)",
            [staffSession.branchId, entityId, auditReason, "The financial transaction was rolled back. No card or account number was stored."],
          );
          return { ok: true };
        }, { notify: false });
      } catch {
        // The rejected operation stays rejected even if the audit row cannot be written.
      }
    }
    send(res, 400, { ok: false, reason });
  }
}

function managementKeyRing() {
  const keys = [];
  if (process.env.LOCAL_JWT_SECRET) keys.push({ kid: "local-1", secret: process.env.LOCAL_JWT_SECRET, issuer: LOCAL_MANAGEMENT_ISSUER });
  if (process.env.LOCAL_JWT_SECRET_PREVIOUS) keys.push({ kid: "local-0", secret: process.env.LOCAL_JWT_SECRET_PREVIOUS, issuer: LOCAL_MANAGEMENT_ISSUER });
  const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  if (process.env.SUPABASE_JWT_SECRET && supabaseUrl) {
    keys.push({ kid: "supabase", secret: process.env.SUPABASE_JWT_SECRET, issuer: `${supabaseUrl}/auth/v1` });
  }
  return keys;
}

async function loadManagementJwt(token, headers) {
  const keys = managementKeyRing();
  const issuers = [...new Set(keys.map((item) => item.issuer))];
  let verified = { ok: false, reason: "management_verifier_not_configured" };
  for (const issuer of issuers) {
    verified = verifyManagementJwt(token, {
      keys: keys.filter((item) => item.issuer === issuer),
      issuer,
      audience: MANAGEMENT_AUDIENCE,
    });
    if (verified.ok) break;
  }
  if (!verified.ok) return null;
  const grants = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [verified.email, null])).rows;
  const selected = selectStaffGrant(grants, headers["x-nac-branch"]);
  if (!selected.ok) return { error: selected.reason };
  return {
    email: verified.email,
    role: selected.role,
    branchId: selected.branchId,
    audience: "management",
    mfaVerified: verified.mfaVerified === true,
  };
}

async function loadSupabaseSession(token, headers) {
  const user = await verifySupabaseAccessToken(token);
  if (!user?.email) return null;
  const grants = (await appPool.query(STAFF_GRANT_LOOKUP_SQL, [user.email, null])).rows;
  const selected = selectStaffGrant(grants, headers["x-nac-branch"]);
  if (!selected.ok) return { error: selected.reason };
  return {
    email: user.email,
    role: selected.role,
    branchId: selected.branchId,
    audience: "management",
    mfaVerified: user.aal === "aal2",
  };
}

const pinSessionCache = new Map();

async function loadServicePinSession(token) {
  if (!token || String(token).split(".").length === 3) return null;
  const tokenHash = hashToken(token);
  const cached = pinSessionCache.get(tokenHash);
  if (cached && Date.now() - cached.at < 120000) return cached.session;
  try {
    const row = (await appPool.query(
      "select employee_id, role, branch_id, audience, tenant_id, locked_until from restaurant_service_session_fast($1)",
      [tokenHash],
    )).rows[0];
    if (!row || row.audience !== "service") return null;
    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) return { error: "pin_locked" };
    const session = {
      email: row.employee_id,
      role: row.role,
      branchId: row.branch_id,
      audience: "service",
      mfaVerified: false,
      tenantId: row.tenant_id || null,
      tokenHash,
      pinCheckedAt: Date.now(),
    };
    pinSessionCache.set(tokenHash, { at: Date.now(), session });
    return session;
  } catch (error) {
    if (error?.code !== "42883") throw error;
  }
  const client = await appPool.connect();
  let service = null;
  let pin = null;
  try {
    await client.query("begin");
    try {
      service = (await client.query(
        "select employee_id, role, branch_id, audience, tenant_id from restaurant_lookup_service_session($1)",
        [tokenHash],
      )).rows[0];
    } catch (error) {
      if (error?.code !== "42883") throw error;
    }
    if (service?.audience === "service") {
      await client.query(
        "select set_config('nac.branch', $1, true), set_config('nac.tenant', $2, true)",
        [service.branch_id, service.tenant_id || ""],
      );
      pin = (await client.query(
        "select role, locked_until from restaurant_service_pins where employee_id = $1 and branch_id = $2 and revoked_at is null",
        [service.employee_id, service.branch_id],
      )).rows[0];
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  if (!service || service.audience !== "service") return null;
  if (!pin) return { error: "pin_revoked" };
  if (pin.role !== service.role) return { error: "role_forbidden" };
  if (pin.locked_until && new Date(pin.locked_until).getTime() > Date.now()) return { error: "pin_locked" };
  const session = {
    email: service.employee_id,
    role: service.role,
    branchId: service.branch_id,
    audience: "service",
    mfaVerified: false,
    tenantId: service.tenant_id || null,
    tokenHash,
    pinCheckedAt: Date.now(),
  };
  pinSessionCache.set(tokenHash, { at: Date.now(), session });
  return session;
}

async function loadSession(token, headers = {}) {
  if (serviceGrantIssuer(token)) {
    const verified = verifyServiceGrant(token, { secret: serviceGrantSecret() });
    if (!verified.ok) return { error: verified.reason };
    return {
      email: verified.employeeId,
      role: verified.role,
      branchId: verified.branchId,
      audience: "service",
      mfaVerified: false,
      tenantId: verified.tenantId,
      pinCheckedAt: Date.now(),
    };
  }
  if (token && String(token).split(".").length === 3) {
    const managed = await loadManagementJwt(token, headers);
    if (managed) return managed;
    return loadSupabaseSession(token, headers);
  }
  const service = token ? await loadServicePinSession(token) : null;
  if (service) return service;
  if (process.env.RESTAURANT_AUTH_MODE === "supabase") return loadSupabaseSession(token, headers);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = (await appPool.query(DEV_SESSION_LOOKUP_SQL, [tokenHash])).rows[0];
  if (row) return { email: row.email, role: row.role, branchId: row.branch_id, tokenHash: row.token_hash, audience: "development" };
  return null;
}

export async function ensureRestaurantPool() {
  if (appPool) return appPool;
  if (process.env.RESTAURANT_DATABASE_URL) {
    const { config } = restaurantPoolConfig(process.env.RESTAURANT_DATABASE_URL);
    appPool = new pg.Pool({
      ...config,
      max: 4,
      connectionTimeoutMillis: 4000,
      idleTimeoutMillis: 30000,
      keepAlive: true,
    });
    try {
      await appPool.query("select 1");
    } catch (error) {
      const failed = appPool;
      appPool = null;
      await failed.end().catch(() => {});
      throw error;
    }
    return appPool;
  }
  await assertMigrated();
  return appPool;
}

async function assertMigrated() {
  if (!process.env.LOCAL_API_ROLE_PASSWORD) {
    throw new Error("LOCAL_API_ROLE_PASSWORD is missing. Run scripts/local-restaurant/migrate.sh");
  }
  const admin = await adminPool.connect();
  try {
    const ready = await admin.query(`
      select
        to_regclass('public.restaurant_dev_sessions') as sessions,
        to_regprocedure('public.restaurant_set_item_modifiers(uuid, jsonb)') as modifiers,
        exists (select 1 from pg_roles where rolname = 'nac_restaurant_api' and rolsuper = false and rolbypassrls = false) as api_role
    `);
    const row = ready.rows[0];
    if (!row.sessions || !row.modifiers || row.api_role !== true) {
      throw new Error("Restaurant migrations are not applied. Run scripts/local-restaurant/migrate.sh");
    }
  } finally {
    admin.release();
  }
  appPool = new pg.Pool({
    host: dbHost,
    port: dbPort,
    database: dbName,
    user: "nac_restaurant_api",
    password: process.env.LOCAL_API_ROLE_PASSWORD,
  });
  const seed = await adminPool.connect();
  try {
    await ensureKhobarTables(seed);
  } finally {
    seed.release();
  }
}

export async function handleWebRequest(request) {
  await ensureRestaurantPool();
  const url = new URL(request.url);
  let pathname = url.pathname;
  for (const prefix of ["/api/restaurant", "/.netlify/functions/restaurant"]) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      pathname = pathname.slice(prefix.length) || "/";
      break;
    }
  }
  const text = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const req = {
    method: request.method,
    url: `${pathname}${url.search}`,
    headers,
    on(event, callback) {
      if (event === "data" && text) callback(Buffer.from(text));
      if (event === "end") queueMicrotask(callback);
    },
  };
  let status = 200;
  const headerBag = {};
  let payload = "";
  const jobs = [];
  const res = {
    reqOrigin: headers.origin || "",
    started: Date.now(),
    defer(job) { jobs.push(job); },
    statusCode: 200,
    setHeader(name, value) { headerBag[name] = value; },
    writeHead(code, extra) {
      status = code;
      if (extra) Object.assign(headerBag, extra);
    },
    end(body) { payload = body || ""; },
    write() {},
    on() {},
  };
  await handleNodeRequest(req, res);
  const response = new Response(payload, { status, headers: headerBag });
  deferredWork.set(response, jobs);
  return response;
}

const deferredWork = new WeakMap();

export function takeDeferredWork(response) {
  return deferredWork.get(response) || [];
}

const direct = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  assertMigrated().then(() => {
    const server = http.createServer(handleNodeRequest);
    const listenHost = process.env.LOCAL_RESTAURANT_LAN === "1" ? "0.0.0.0" : "127.0.0.1";
    server.listen(port, listenHost, () => {
      process.stdout.write(`local restaurant api on ${listenHost}:${port}\n`);
      const beat = () => {
        tickMonitors(adminPool, withStaff).then((result) => {
          const failed = (result.results || []).filter((row) => row.ok === false);
          if (failed.length) process.stderr.write(`service monitor ${failed.map((row) => row.reason).join(",")}\n`);
        }).catch((error) => {
          process.stderr.write(`service monitor ${error.message}\n`);
        });
      };
      beat();
      setInterval(beat, 15000);
    });
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}

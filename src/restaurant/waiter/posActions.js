/**
 * Waiter terminal actions. Mutations go through performServiceAction
 * with the current revision. This module does not open a second store.
 */
import { performServiceAction } from "../contracts";
import { planDiscount } from "../platformContract";

export const CLOCK_KEY = "nac-waiter-pos-clock:v1";
export const COURSE_KEY = "nac-waiter-pos-course:v1";
export const DRAFT_KEY = "nac-waiter-pos-drafts:v1";
export const DRAFT_SCOPE_KEY = "nac-waiter-pos-drafts:v2";

function draftText(value) {
  return String(value || "").trim();
}

const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function readDraftDocument(store) {
  if (!store || typeof store.getItem !== "function") return { records: [] };
  try {
    const parsed = JSON.parse(store.getItem(DRAFT_SCOPE_KEY) || "null");
    if (parsed && parsed.v === 2 && Array.isArray(parsed.records)) return parsed;
  } catch {
    return { records: [] };
  }
  return { records: [] };
}

function boundedString(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function finiteNumber(value) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function usableModifier(modifier) {
  if (!modifier || typeof modifier !== "object" || Array.isArray(modifier)) return null;
  const id = boundedString(modifier.id, 80);
  if (!id) return null;
  const cleaned = {
    id,
    name: boundedString(modifier.name, 120),
  };
  const price = finiteNumber(modifier.price);
  if (price != null) cleaned.price = price;
  if (typeof modifier.reason === "string") cleaned.reason = boundedString(modifier.reason, 40);
  if (modifier.required === true) cleaned.required = true;
  if (typeof modifier.groupId === "string" && boundedString(modifier.groupId, 80)) {
    cleaned.groupId = boundedString(modifier.groupId, 80);
  }
  return cleaned;
}

function usableModifiers(modifiers) {
  if (!Array.isArray(modifiers)) return [];
  return modifiers.map(usableModifier).filter(Boolean);
}

function usableDraftLine(line) {
  if (!line || typeof line !== "object" || Array.isArray(line)) return null;
  if (typeof line.localId !== "string" || typeof line.itemId !== "string" || typeof line.name !== "string") return null;
  if (line.course != null && typeof line.course !== "string") return null;
  if (line.instructions != null && typeof line.instructions !== "string") return null;
  if (line.modifiers != null && !Array.isArray(line.modifiers)) return null;
  if (line.droppedModifiers != null && !Array.isArray(line.droppedModifiers)) return null;
  const localId = boundedString(line.localId, 80);
  const itemId = boundedString(line.itemId, 80);
  const name = boundedString(line.name, 120);
  const quantity = Number(line.quantity);
  const price = finiteNumber(line.price);
  if (!localId || !itemId || !name || !Number.isInteger(quantity) || quantity < 1 || price == null) return null;
  const cleaned = {
    localId,
    itemId,
    name,
    quantity,
    price,
    modifiers: usableModifiers(line.modifiers),
    droppedModifiers: usableModifiers(line.droppedModifiers),
    instructions: typeof line.instructions === "string" ? line.instructions.slice(0, 140) : "",
    course: boundedString(line.course, 40) || "Table",
    held: line.held === true,
  };
  if (line.seat === "table" || (Number.isInteger(line.seat) && line.seat > 0)) cleaned.seat = line.seat;
  if (typeof line.station === "string" && boundedString(line.station, 32)) cleaned.station = boundedString(line.station, 32);
  if (typeof line.categorySlug === "string" && boundedString(line.categorySlug, 40)) cleaned.categorySlug = boundedString(line.categorySlug, 40);
  const unitPrice = finiteNumber(line.unitPrice);
  if (unitPrice != null) cleaned.unitPrice = unitPrice;
  return cleaned;
}

function usableDraftLines(lines) {
  if (!Array.isArray(lines)) return [];
  return lines.map(usableDraftLine).filter(Boolean);
}

function freshTombstones(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((row) => row && typeof row === "object" && boundedString(row.localId, 80) && Number.isFinite(Number(row.savedAt)))
    .filter((row) => now - Number(row.savedAt) <= DRAFT_MAX_AGE_MS)
    .map((row) => ({ localId: boundedString(row.localId, 80), savedAt: Number(row.savedAt) }));
}

function lineSignature(line) {
  return JSON.stringify(usableDraftLine(line));
}

function sentClientKeys(state, sessionId) {
  const keys = new Set();
  const order = (state?.orders || []).find((row) => row.sessionId === sessionId);
  (order?.items || []).forEach((item) => {
    if (typeof item?.clientKey === "string" && item.clientKey) keys.add(item.clientKey);
    if (typeof item?.id === "string" && item.id.startsWith("sent-")) keys.add(item.id.slice(5));
  });
  return keys;
}

export function mergeWaiterDraftSession({
  latestLines,
  latestTombstones,
  baselineLines,
  localLines,
  tombstoneIds,
  now = Date.now(),
} = {}) {
  const baseline = usableDraftLines(baselineLines);
  const local = usableDraftLines(localLines);
  const latest = usableDraftLines(latestLines);
  const baselineById = new Map(baseline.map((line) => [line.localId, line]));
  const localById = new Map(local.map((line) => [line.localId, line]));
  const tombstones = new Map();
  freshTombstones(latestTombstones, now).forEach((row) => tombstones.set(row.localId, row));
  (Array.isArray(tombstoneIds) ? tombstoneIds : []).forEach((localId) => {
    const id = boundedString(localId, 80);
    if (id) tombstones.set(id, { localId: id, savedAt: now });
  });
  baseline.forEach((line) => {
    if (!localById.has(line.localId)) tombstones.set(line.localId, { localId: line.localId, savedAt: now });
  });
  const merged = new Map();
  latest.forEach((line) => {
    if (!tombstones.has(line.localId)) merged.set(line.localId, line);
  });
  local.forEach((line) => {
    const previous = baselineById.get(line.localId);
    const changed = !previous || lineSignature(previous) !== lineSignature(line);
    if (changed && !tombstones.has(line.localId)) merged.set(line.localId, line);
  });
  tombstones.forEach((_, localId) => merged.delete(localId));
  return {
    lines: [...merged.values()],
    tombstones: [...tombstones.values()],
  };
}

function opaqueScopeId(value) {
  const text = draftText(value) || "scope";
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function draftRecordFresh(row, now = Date.now()) {
  const savedAt = Number(row?.savedAt);
  if (!Number.isFinite(savedAt)) return false;
  return now - savedAt <= DRAFT_MAX_AGE_MS;
}

function sameDraftLines(left, right) {
  return JSON.stringify(usableDraftLines(left)) === JSON.stringify(usableDraftLines(right));
}

export function nextWaiterDraftId({ branchId, userId, sessionId } = {}) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {
      // Fall through to the scoped fallback.
    }
  }
  const suffix = `${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  const prefix = [
    "draft",
    opaqueScopeId(branchId || "branch"),
    opaqueScopeId(userId || "waiter"),
    opaqueScopeId(sessionId || "session"),
  ].join(":");
  const budget = Math.max(8, 80 - suffix.length - 1);
  return `${prefix.slice(0, budget)}:${suffix}`.slice(0, 80);
}

export function readWaiterDrafts(store) {
  if (!store || typeof store.getItem !== "function") return {};
  try {
    const parsed = JSON.parse(store.getItem(DRAFT_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeWaiterDrafts(store, drafts) {
  if (!store || typeof store.setItem !== "function") return;
  store.setItem(DRAFT_KEY, JSON.stringify(drafts && typeof drafts === "object" ? drafts : {}));
}

export function readScopedWaiterDrafts(store, { branchId, userId, now = Date.now() } = {}) {
  const branch = draftText(branchId);
  const user = draftText(userId);
  if (!branch || !user) return {};
  const drafts = {};
  readScopedWaiterDraftRecords(store, now).forEach((row) => {
    if (draftText(row?.branchId) !== branch || draftText(row?.userId) !== user) return;
    if (!draftText(row?.sessionId) || !Array.isArray(row?.lines)) return;
    drafts[row.sessionId] = row.lines;
  });
  return drafts;
}

function strictDraftRecords(raw, now = Date.now()) {
  if (raw == null || raw === "") return [];
  const parsed = JSON.parse(raw);
  if (!parsed || parsed.v !== 2 || !Array.isArray(parsed.records)) throw new Error("malformed_drafts");
  return parsed.records.filter((row) => (
    draftText(row?.branchId) && draftText(row?.userId) && draftText(row?.tableId) && draftText(row?.sessionId) && Array.isArray(row?.lines) && draftRecordFresh(row, now)
  )).map((row) => ({
    ...row,
    lines: usableDraftLines(row.lines),
    tombstones: freshTombstones(row.tombstones, now),
  }));
}

export function readScopedWaiterDraftSnapshot(store, now = Date.now()) {
  if (!store || typeof store.getItem !== "function") return { ok: false, records: [] };
  try {
    return { ok: true, records: strictDraftRecords(store.getItem(DRAFT_SCOPE_KEY), now) };
  } catch {
    return { ok: false, records: [] };
  }
}

export function reconcileWaiterSendLines({
  localLines,
  storedLines,
  tombstoneIds,
  sentKeys,
  storageOk,
  unpersistedIds,
} = {}) {
  const displayed = usableDraftLines(localLines);
  const storedById = new Map(usableDraftLines(storedLines).map((line) => [line.localId, line]));
  const unpersisted = new Set(
    [...(unpersistedIds instanceof Set ? unpersistedIds : (unpersistedIds || []))]
      .map((value) => String(value || "").trim())
      .filter(Boolean),
  );
  const blocked = new Set([
    ...(Array.isArray(tombstoneIds) ? tombstoneIds : []),
    ...(sentKeys instanceof Set ? [...sentKeys] : (sentKeys || [])),
  ].map((value) => String(value || "").trim()).filter(Boolean));
  if (!storageOk) {
    return { lines: displayed, conflict: true, readError: true };
  }
  const kept = [];
  let conflict = false;
  displayed.forEach((line) => {
    if (blocked.has(line.localId)) {
      conflict = true;
      return;
    }
    if (unpersisted.has(line.localId)) {
      kept.push(line);
      return;
    }
    const stored = storedById.get(line.localId);
    if (!stored) {
      conflict = true;
      return;
    }
    if (lineSignature(stored) !== lineSignature(line)) {
      conflict = true;
      kept.push(stored);
      return;
    }
    kept.push(line);
  });
  return { lines: kept, conflict, readError: false };
}

export function acceptedWaiterClientKeys(state, sessionId) {
  return sentClientKeys(state, sessionId);
}

export function readScopedWaiterDraftRecords(store, now = Date.now()) {
  try {
    const document = readDraftDocument(store);
    let stamped = false;
    const records = document.records.map((row) => {
      if (Number.isFinite(Number(row?.savedAt))) return row;
      stamped = true;
      return { ...row, savedAt: now };
    });
    if (stamped && store && typeof store.setItem === "function") {
      store.setItem(DRAFT_SCOPE_KEY, JSON.stringify({ v: 2, records }));
    }
    return records.filter((row) => (
      draftText(row?.branchId) && draftText(row?.userId) && draftText(row?.tableId) && draftText(row?.sessionId) && Array.isArray(row?.lines) && draftRecordFresh(row, now)
    )).map((row) => ({
      ...row,
      lines: usableDraftLines(row.lines),
      tombstones: freshTombstones(row.tombstones, now),
    }));
  } catch {
    return [];
  }
}

export function writeScopedWaiterDrafts(store, { branchId, userId, drafts, sessions, baselines, tombstones, now = Date.now() } = {}) {
  if (!store || typeof store.setItem !== "function") return { ok: false, reason: "storage_unavailable" };
  const branch = draftText(branchId);
  const user = draftText(userId);
  if (!branch || !user) return { ok: false, reason: "scope_required" };
  try {
    const sessionById = new Map((sessions || []).map((row) => [row.id, row]));
    const incoming = drafts && typeof drafts === "object" ? drafts : {};
    const baselineMap = baselines && typeof baselines === "object" ? baselines : null;
    const tombstoneMap = tombstones && typeof tombstones === "object" ? tombstones : {};
    const touched = new Set(Object.keys(incoming));
    if (typeof store.getItem !== "function") return { ok: false, reason: "storage_unavailable" };
    const existing = strictDraftRecords(store.getItem(DRAFT_SCOPE_KEY), now);
    const kept = existing.filter((row) => !(
      draftText(row.branchId) === branch && draftText(row.userId) === user && touched.has(row.sessionId)
    ));
    const written = {};
    Object.entries(incoming).forEach(([sessionId, lines]) => {
      const session = sessionById.get(sessionId);
      if (!session || draftText(session.branchId || branch) !== branch || !draftText(session.tableId)) return;
      const previous = existing.find((row) => (
        draftText(row.branchId) === branch && draftText(row.userId) === user && row.sessionId === sessionId
      ));
      const merged = baselineMap
        ? mergeWaiterDraftSession({
          latestLines: previous?.lines || [],
          latestTombstones: previous?.tombstones || [],
          baselineLines: baselineMap[sessionId] || [],
          localLines: lines,
          tombstoneIds: tombstoneMap[sessionId] || [],
          now,
        })
        : {
          lines: usableDraftLines(lines).filter((line) => !(previous?.tombstones || []).some((row) => row.localId === line.localId)),
          tombstones: freshTombstones([
            ...(previous?.tombstones || []),
            ...((tombstoneMap[sessionId] || []).map((localId) => ({ localId, savedAt: now }))),
          ], now),
        };
      written[sessionId] = merged.lines;
      if (!merged.lines.length && !merged.tombstones.length) return;
      kept.push({
        branchId: branch,
        userId: user,
        tableId: session.tableId,
        sessionId,
        lines: merged.lines,
        tombstones: merged.tombstones,
        savedAt: previous && sameDraftLines(previous.lines, merged.lines) && Number.isFinite(Number(previous.savedAt))
          ? Number(previous.savedAt)
          : now,
      });
    });
    store.setItem(DRAFT_SCOPE_KEY, JSON.stringify({ v: 2, records: kept }));
    return { ok: true, drafts: written };
  } catch {
    return { ok: false, reason: "storage_unavailable" };
  }
}

function orderIsLocked(state, session) {
  if (!session || session.status !== "open") return true;
  const order = (state.orders || []).find((row) => row.sessionId === session.id);
  const bills = (state.bills || []).filter((row) => row.sessionId === session.id);
  if (!order || order.status === "closed" || order.status === "paid") return true;
  if (!bills.length) return false;
  return !bills.some((bill) => bill.status !== "paid" && bill.status !== "closed");
}

export function restoreWaiterDrafts({ state, branchId, userId, records } = {}) {
  const branch = draftText(branchId);
  const user = draftText(userId);
  const restored = {};
  if (!state || !branch || !user) return restored;
  (records || []).forEach((row) => {
    if (draftText(row?.branchId) !== branch || draftText(row?.userId) !== user) return;
    const tombstoned = new Set(freshTombstones(row?.tombstones).map((item) => item.localId));
    const sent = sentClientKeys(state, row.sessionId);
    const lines = usableDraftLines(row?.lines).filter((line) => !tombstoned.has(line.localId) && !sent.has(line.localId));
    if (!lines.length) return;
    const session = (state.sessions || []).find((item) => item.id === row.sessionId);
    if (!session || session.status !== "open") return;
    if (draftText(session.branchId || state.branchId) !== branch) return;
    if (draftText(session.tableId) !== draftText(row.tableId)) return;
    if (orderIsLocked(state, session)) return;
    restored[session.id] = lines;
  });
  return restored;
}

export const COURSES = Object.freeze(["Table", "Starter", "Main", "Dessert"]);

export const MISSING_CONTRACT_ACTIONS = Object.freeze([
  { id: "print", note: "No print action. This terminal does not print." },
  { id: "voidItem", note: "A future waiter action. Sent items cannot be voided." },
  { id: "correctItem", note: "A future waiter action. Sent quantity and add-ons stay as sent." },
  { id: "discount", note: "Discount planning does not post, and the waiter role is not permitted." },
  { id: "tags", note: "No tag action on the service." },
  { id: "course", note: "Order lines have no course field. Course labels stay on this terminal." },
  { id: "sessionOpenedAt", note: "Sessions have no opened-at time. Elapsed time is a terminal clock." },
  { id: "tax", note: "The check total has no tax line." },
  { id: "guestRename", note: "A seated guest name cannot be edited." },
  { id: "routeItem", note: "A future kitchen action. Bar tickets cannot be posted, so drinks stay on the check." },
]);

const NOTICE = Object.freeze({
  party_size_invalid: "Enter the number of guests.",
  guest_name_required: "Enter a guest name.",
  table_inactive: "This table is not in service.",
  table_not_assigned: "Seat the table before opening the order.",
  session_already_open: "This table already has an order.",
  table_unavailable: "This table is not free.",
  item_not_available: "That product is not on this menu.",
  item_unavailable: "That product is unavailable.",
  modifier_not_available: "That add-on is not on this product.",
  preparation_required: "Choose the preparation before adding this item.",
  preparation_not_available: "That preparation is not on this product.",
  modifier_duplicate: "That add-on is already selected.",
  item_not_in_menu: "That product is not on the published menu.",
  sign_in_failed: "Sign-in failed.",
  sign_in_required: "Sign in again.",
  service_unavailable: "The restaurant service did not respond. Nothing was sent.",
  rate_limited: "Too many sign-in attempts. Wait a minute.",
  nothing_to_send: "Nothing new to send.",
  bar_route_not_posted: "These drinks stay on the check. A bar ticket cannot be posted yet.",
  station_not_recorded: "Station is not recorded for these items, so they stayed on the check.",
  station_not_configured: "Pending Routing. The price was saved. This item was not sent to a preparation station.",
  price_unavailable: "The price could not be recorded, so the item was not submitted.",
  ticket_not_ready: "The kitchen has not marked this ready.",
  ticket_closed: "This ticket is already served.",
  service_conflict: "This table changed. Try that again.",
  role_forbidden: "That action is not available on this terminal.",
  quantity_invalid: "Enter a quantity from 1 to 99.",
});

export function noticeFor(reason) {
  return NOTICE[reason] || "That action is not available.";
}

export function callService(restaurant, role, action, payload) {
  const revision = restaurant.state.revision;
  const args = Array.isArray(payload) ? [...payload, revision] : [payload, revision];
  return performServiceAction(restaurant, role, action, args);
}

export function serviceClock(date = new Date()) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function serviceDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function posMoney(value) {
  if (!Number.isFinite(value)) return "Amount unavailable";
  return `${value.toFixed(2)} SAR`;
}

export function seatCaption(table) {
  if (table?.capacity === "verified" && Number.isInteger(table.maxSeats)) {
    if (Number.isInteger(table.minSeats) && table.minSeats !== table.maxSeats) {
      return `${table.minSeats}–${table.maxSeats} seats`;
    }
    return `${table.maxSeats} seats`;
  }
  return "Seats unverified";
}

export function elapsedLabel(startedAt, now) {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now)) return null;
  const minutes = Math.floor(Math.max(0, now - startedAt) / 60000);
  if (minutes < 1) return "Just seated";
  if (minutes === 1) return "1 min";
  return `${minutes} min`;
}

export function readMap(storage, key) {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(key) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberSeating(storage, sessionId, at) {
  if (!storage || !sessionId || !Number.isFinite(at)) return;
  const map = readMap(storage, CLOCK_KEY);
  if (map[sessionId] != null) return;
  map[sessionId] = at;
  storage.setItem(CLOCK_KEY, JSON.stringify(map));
}

export function rememberCourses(storage, pairs) {
  if (!storage) return;
  const map = readMap(storage, COURSE_KEY);
  (pairs || []).forEach(({ id, course }) => {
    if (id && course) map[id] = course;
  });
  storage.setItem(COURSE_KEY, JSON.stringify(map));
}

export function groupCatalogue(lines) {
  const categories = new Map();
  (lines || []).filter((line) => line.available !== false).forEach((line) => {
    const categoryId = line.categoryId || "menu";
    if (!categories.has(categoryId)) {
      categories.set(categoryId, {
        id: categoryId,
        name: line.categoryName || "Menu",
        sort: Number.isFinite(line.categorySort) ? line.categorySort : 99,
        sections: new Map(),
      });
    }
    const category = categories.get(categoryId);
    const sectionId = line.sectionId || `${categoryId}:items`;
    if (!category.sections.has(sectionId)) {
      category.sections.set(sectionId, {
        id: sectionId,
        name: line.sectionName || "Menu",
        sort: Number.isFinite(line.sectionSort) ? line.sectionSort : 99,
        image: line.image || null,
        items: [],
      });
    }
    const section = category.sections.get(sectionId);
    if (!section.image && line.image) section.image = line.image;
    section.items.push(line);
  });
  return [...categories.values()]
    .sort((left, right) => left.sort - right.sort || left.name.localeCompare(right.name))
    .map((category) => ({
      ...category,
      sections: [...category.sections.values()].sort((left, right) => left.sort - right.sort || left.name.localeCompare(right.name)),
    }));
}

function band(value, size) {
  const number = Number.isFinite(value) ? value : 50;
  return Math.round(number / size) * size;
}

export function placeTables(tables) {
  const source = tables || [];
  if (!source.length) return [];
  const rows = new Map();
  source.forEach((table) => {
    const key = band(table.y, 12);
    const list = rows.get(key) || [];
    list.push(table);
    rows.set(key, list);
  });
  const visualRows = [];
  [...rows.keys()].sort((left, right) => left - right).forEach((key) => {
    const list = rows.get(key).slice().sort((left, right) => (
      (Number.isFinite(left.x) ? left.x : 0) - (Number.isFinite(right.x) ? right.x : 0)
      || String(left.label).localeCompare(String(right.label), undefined, { numeric: true })
    ));
    for (let index = 0; index < list.length; index += 5) visualRows.push(list.slice(index, index + 5));
  });
  const placed = [];
  visualRows.forEach((list, rowIndex) => {
    list.forEach((table, column) => {
      placed.push({
        table,
        left: ((column + 1) / (list.length + 1)) * 100,
        top: ((rowIndex + 0.5) / visualRows.length) * 100,
      });
    });
  });
  return placed;
}

function existingOrder(state, tableId) {
  const session = state.sessions.find((row) => row.tableId === tableId && row.status === "open") || null;
  if (!session) return null;
  const order = state.orders.find((row) => row.sessionId === session.id) || null;
  const ticket = state.tickets.find((row) => row.orderId === order?.id && (row.station || "pass") === "pass") || null;
  return { session, order, ticket };
}

export function openTableOrder(restaurant, { tableId, partySize, guestName, now = new Date() } = {}) {
  const table = restaurant.state.tables.find((row) => row.id === tableId);
  if (!table || table.active === false || table.removed) {
    return { ok: false, reason: "table_inactive", writes: 0 };
  }
  const open = existingOrder(restaurant.state, tableId);
  if (open) return { ok: true, ...open, created: false, revision: restaurant.state.revision, writes: 0 };

  const seated = restaurant.state.reservations.find((row) => row.tableId === tableId && row.status === "seated");
  if (!seated) {
    const covers = Number(partySize);
    if (!Number.isInteger(covers) || covers < 1 || covers > 20) {
      return { ok: false, reason: "party_size_invalid", writes: 0 };
    }
    const name = String(guestName || "Walk-in").trim().slice(0, 80) || "Walk-in";
    const reserved = callService(restaurant, "host", "reserve", {
      guestName: name,
      partySize: covers,
      time: serviceClock(now),
      date: serviceDay(now),
    });
    if (!reserved.ok) return reserved;
    const assigned = callService(restaurant, "host", "assignTable", [reserved.reservation.id, tableId]);
    if (!assigned.ok) {
      callService(restaurant, "host", "cancelReservation", reserved.reservation.id);
      return assigned;
    }
  }

  const opened = callService(restaurant, "waiter", "openSession", tableId);
  if (!opened.ok) return opened;
  return { ...opened, created: true };
}

export function sendStagedItems(restaurant, sessionId, lines) {
  const staged = lines || [];
  if (!staged.length) return { ok: false, reason: "nothing_to_send", sent: [], writes: 0 };
  const before = existingOrder(restaurant.state, restaurant.state.sessions.find((row) => row.id === sessionId)?.tableId);
  const sent = [];
  for (const line of staged) {
    const result = callService(restaurant, "waiter", "addItem", [sessionId, {
      itemId: line.itemId,
      quantity: line.quantity,
      modifierIds: (line.modifiers || []).map((modifier) => modifier.id),
      instructions: line.instructions || "",
    }]);
    if (!result.ok) return { ...result, sent };
    sent.push({ item: result.item, course: line.course || null, ticket: result.ticket });
  }
  const order = restaurant.state.orders.find((row) => row.sessionId === sessionId) || null;
  const ticket = restaurant.state.tickets.find((row) => row.orderId === order?.id && (row.station || "pass") === "pass") || null;
  return {
    ok: true,
    sent,
    order,
    ticket,
    sameTicket: Boolean(before?.ticket && ticket && before.ticket.id === ticket.id),
    writes: 0,
  };
}

function normalizeStation(value) {
  const station = String(value || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(station)) return null;
  if (station === "kitchen") return "pass";
  return station;
}

export function resolveStation(line) {
  const explicit = normalizeStation(line?.station);
  if (!explicit) return { station: null, source: "missing", reason: "station_not_configured", writes: 0 };
  return { station: explicit, source: "configuration", writes: 0 };
}

export function stationLabel(station) {
  if (station === "bar") return "Bar";
  if (station === "pass" || station === "kitchen") return "Kitchen";
  return "Station not recorded";
}

function moneyNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const match = String(value ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

export function unitPriceOf(line) {
  if (Number.isFinite(line?.unitPrice)) return line.unitPrice;
  const quantity = Number(line?.quantity);
  const price = moneyNumber(line?.price);
  if (price == null || !Number.isInteger(quantity) || quantity < 1) return null;
  return price / quantity;
}

export function orderLineSummary(line) {
  const quantity = Number(line?.quantity);
  const total = moneyNumber(line?.price);
  const modifiers = (line?.modifiers || []).map((modifier) => ({
    id: modifier.id,
    name: modifier.name,
    amount: moneyNumber(modifier.price),
    required: modifier.required === true,
  }));
  const preparations = modifiers.filter((modifier) => modifier.required || modifier.amount === 0 || ["fried", "scrambled", "poached"].includes(String(modifier.id)));
  const addons = modifiers.filter((modifier) => !preparations.includes(modifier) && modifier.amount != null && modifier.amount > 0);
  const names = new Set([...preparations, ...addons].map((modifier) => String(modifier.name || "").toLowerCase()));
  const instructions = String(line?.instructions || "")
    .split(" · ")
    .map((part) => part.trim())
    .filter((part) => part && !names.has(part.toLowerCase()))
    .join(" · ");
  const unit = total != null && Number.isInteger(quantity) && quantity >= 1 ? total / quantity : null;
  return {
    quantity: Number.isInteger(quantity) ? quantity : null,
    unit,
    total,
    preparations,
    addons,
    instructions,
  };
}

export function sendToStation(restaurant, sessionId, lines, destination) {
  const staged = lines || [];
  const kitchen = [];
  const bar = [];
  const unassigned = [];
  staged.forEach((line) => {
    const resolved = resolveStation(line);
    if (resolved.station === "bar") bar.push({ ...line, station: "bar" });
    else if (resolved.station === "pass") kitchen.push({ ...line, station: "pass" });
    else unassigned.push(line);
  });
  const ticketsBefore = restaurant.state.tickets.length;
  if (destination === "bar") {
    return {
      ok: false,
      applied: false,
      reason: bar.length ? "bar_route_not_posted" : (unassigned.length ? "station_not_recorded" : "nothing_to_send"),
      sent: [],
      held: bar,
      skipped: kitchen.concat(unassigned),
      tickets: restaurant.state.tickets.length,
      writes: 0,
    };
  }
  if (destination !== "kitchen") {
    return { ok: false, reason: "station_not_recorded", sent: [], writes: 0 };
  }
  if (!kitchen.length) {
    return {
      ok: false,
      reason: unassigned.length && !bar.length ? "station_not_recorded" : "nothing_to_send",
      sent: [],
      held: bar.concat(unassigned),
      skipped: bar.concat(unassigned),
      tickets: ticketsBefore,
      writes: 0,
    };
  }
  const posted = sendStagedItems(restaurant, sessionId, kitchen);
  return {
    ...posted,
    held: bar.concat(unassigned),
    skipped: bar.concat(unassigned),
    tickets: restaurant.state.tickets.length,
    openedTicket: restaurant.state.tickets.length > ticketsBefore,
    writes: 0,
  };
}

export function markOrderServed(restaurant, orderId) {
  return callService(restaurant, "waiter", "markServed", orderId);
}

export function discountAttempt(restaurant) {
  const bill = restaurant.state.bills.find((row) => row.branchId === restaurant.state.branchId && row.status !== "paid") || null;
  const before = restaurant.state.revision;
  const plan = planDiscount({ role: "waiter", bill, amount: 1 });
  return {
    ok: false,
    applied: false,
    reason: plan.reason,
    revision: restaurant.state.revision,
    unchanged: restaurant.state.revision === before,
    writes: 0,
  };
}

export function checkTotal(sentItems, stagedLines) {
  const sent = (sentItems || []).map((item) => item.price);
  const waiting = (stagedLines || []).map((line) => line.price);
  if ([...sent, ...waiting].some((value) => !Number.isFinite(value))) return null;
  return [...sent, ...waiting].reduce((sum, value) => sum + value, 0);
}

export function selectionError(line, modifierIds) {
  const selected = modifierIds || [];
  const groups = new Map();
  for (const modifier of line?.modifiers || []) {
    if (modifier.required !== true) continue;
    const key = modifier.groupId || modifier.id;
    const group = groups.get(key) || {
      min: modifier.min ?? 1,
      max: modifier.max ?? 1,
      count: 0,
      name: modifier.groupName || modifier.name,
    };
    if (selected.includes(modifier.id)) group.count += 1;
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.count < group.min) return `Choose ${group.name}.`;
    if (group.count > group.max) return `Choose no more than ${group.max} ${group.name}.`;
  }
  const optional = new Set();
  for (const id of selected) {
    const modifier = (line?.modifiers || []).find((row) => row.id === id);
    if (!modifier) return "That add-on is not on this product.";
    if (modifier.priceStatus === "unverified" || modifier.priceKind === "unverified") {
      return `${modifier.groupName || modifier.name} has no approved price. It was not added.`;
    }
    if (modifier.required === true) continue;
    if (optional.has(id)) return "That add-on is already selected.";
    optional.add(id);
  }
  return null;
}

export function stagedPrice(product, modifierIds, quantity) {
  const picked = (modifierIds || [])
    .map((id) => product.modifiers.find((modifier) => modifier.id === id))
    .filter(Boolean);
  if (picked.length !== (modifierIds || []).length) return null;
  if (picked.some((modifier) => modifier.priceKind === "unverified" || !Number.isFinite(Number(modifier.price)))) return null;
  const unit = product.price + picked.reduce((sum, modifier) => sum + Number(modifier.price), 0);
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 99 || !Number.isFinite(unit)) return null;
  return { modifiers: picked, price: unit * qty, quantity: qty };
}

export function tableTone(status) {
  if (status === "occupied") return "dining";
  if (status === "assigned" || status === "combined") return "seated";
  if (status === "open") return "free";
  return "closed";
}

export function kitchenLabel(ticket, itemStatus) {
  if (itemStatus === "cancelled") return "Cancelled";
  if (itemStatus === "served" || ticket?.status === "served") return "Served";
  if (itemStatus === "ready" || ticket?.status === "ready") return "Ready";
  if (itemStatus === "preparing" || ticket?.status === "preparing") return "Preparing";
  if (itemStatus === "accepted" || ticket?.status === "accepted") return "Accepted";
  if (itemStatus === "cancelled") return "Cancelled";
  if (ticket?.status === "queued" || itemStatus === "ordered" || itemStatus === "queued") return "Sent";
  return "Not sent";
}

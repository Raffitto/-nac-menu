/**
 * Local guest self-seating. Public ordering stays off unless this demo process is running.
 * Prices, holds, and table claims are decided here. The browser cannot supply them.
 */
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { tableAvailability } from "../../src/restaurant/guest/arrivalRules.js";
import { publishEvent } from "./connectedStore.mjs";

const require = createRequire(import.meta.url);
const { inclusiveVat, equalSplit } = require("../../src/restaurant/halala.js");
const QRCode = require("qrcode");

const HOSTS = { khobar: "host.khobar@nac.test" };
const limits = new Map();
const HOLD_MS = 180000;
const ASSIST_REPEAT_MS = 120000;
const ESCALATE_MS = 10 * 60000;

function limited(key, max) {
  const now = Date.now();
  const recent = (limits.get(key) || []).filter((at) => now - at < 60000);
  recent.push(now);
  limits.set(key, recent);
  return recent.length > max;
}

function hash(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function newCode() {
  return randomBytes(18).toString("base64url");
}

function privateLanHost(value) {
  const parts = String(value || "").split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  if (parts[0] === 10 || (parts[0] === 192 && parts[1] === 168)) return true;
  return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

function origin(pageOrigin) {
  const fallback = "http://localhost:4196/?nac-qr=local&nac-table=";
  if (!pageOrigin) return fallback;
  try {
    const url = new URL(pageOrigin);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const lan = process.env.LOCAL_RESTAURANT_LAN === "1" && privateLanHost(url.hostname);
    if (url.protocol !== "http:" || url.port !== "4196" || (!loopback && !lan)) return fallback;
    return `${url.origin}/?nac-qr=local&nac-table=`;
  } catch {
    return fallback;
  }
}

function paymentKeyFor(lines) {
  const ids = lines.map((line) => line.id).sort().join(",");
  return `guest-lines:${hash(ids)}`;
}

function refused(reason, extra = {}) {
  return { ok: false, reason, paymentCaptured: false, guestPayments: false, ...extra };
}

async function policy(client, branchId) {
  const row = (await client.query(
    "select ordering_suspended, self_seating, hold_seconds from restaurant_guest_branch_policy where branch_id = $1",
    [branchId],
  )).rows[0];
  return {
    ordering_suspended: row?.ordering_suspended === true,
    self_seating: row?.self_seating !== false,
    hold_seconds: row?.hold_seconds || 180,
  };
}

async function floor(deps, branchId) {
  const email = HOSTS[branchId];
  if (!email) return null;
  return deps.withStaff(email, branchId, async (client) => ({
    snap: await deps.snapshot(client, branchId),
    policy: await policy(client, branchId),
    client,
  }));
}

function describe(bundle, tableId) {
  const table = bundle.snap.state.tables.find((row) => row.id === tableId);
  const availability = tableAvailability({
    table,
    reservations: bundle.snap.state.reservations,
    suspended: bundle.policy.ordering_suspended || bundle.policy.self_seating === false,
  });
  return { table, availability };
}

async function loadCheckout(pool, token) {
  if (!token) return null;
  return (await pool.query("select * from restaurant_lookup_guest_checkout($1)", [hash(token)])).rows[0] || null;
}

function resolveItem(menu, body) {
  const id = body.itemId ? String(body.itemId) : "";
  const name = String(body.name || "").trim();
  const byId = (menu.items || []).find((row) => String(row.id) === id && row.active !== false && row.sold_out !== true);
  if (byId) return byId;
  const matches = (menu.items || []).filter((row) => (row.name_en || row.name) === name && row.active !== false && row.sold_out !== true);
  const prices = new Set(matches.map((row) => row.price));
  return matches.length && prices.size === 1 ? matches[0] : null;
}

function resolveModifiers(item, body, addonById, addonIdsByItem) {
  const allowed = addonIdsByItem.get(String(item.id)) || new Set();
  const ids = [];
  for (const raw of body.modifierIds || []) {
    if (!allowed.has(String(raw)) || !addonById.has(String(raw))) return refused("modifier_not_available");
    ids.push(String(raw));
  }
  for (const name of body.modifierNames || []) {
    const found = [];
    for (const [id, addon] of addonById.entries()) {
      if ((addon?.name_en || addon?.name) === name && allowed.has(String(id))) found.push(String(id));
    }
    if (found.length !== 1) return refused("modifier_not_available");
    ids.push(found[0]);
  }
  return { ok: true, ids };
}

async function quoteFor(client, checkout, partySize) {
  const lines = (await client.query(
    "select id, item_name, quantity, line_minor, modifier_ids, note, settled_at from restaurant_guest_checkout_lines where checkout_id = $1 order by id",
    [checkout.id],
  )).rows;
  const gross = lines.reduce((sum, line) => sum + Number(line.line_minor), 0);
  const vat = inclusiveVat(gross);
  return {
    ok: true,
    lines: lines.map((line) => ({
      id: line.id,
      name: line.item_name,
      quantity: line.quantity,
      lineMinor: line.line_minor,
      note: line.note,
      settled: Boolean(line.settled_at),
    })),
    grossMinor: gross,
    vatMinor: vat?.vatMinor ?? null,
    taxableMinor: vat?.taxableMinor ?? null,
    preparedEqualSplit: partySize > 1 ? equalSplit(gross, Math.min(partySize, 12)) : null,
    simulated: true,
    receipt: "Simulated receipt. This is not a Saudi tax invoice.",
    paymentCaptured: false,
    guestPayments: false,
  };
}

async function paySessionBill(deps, cashier, branchId, sessionId, amountMinor, idempotencyKey) {
  return deps.withStaff(cashier, branchId, async (client) => {
    const round = (await client.query("select id from restaurant_open_billing_round($1)", [sessionId])).rows[0];
    if (!round?.id) return refused("bill_not_opened");
    const recorded = await deps.act(client, cashier, "recordSimulatedPayment", [{}, {
      billId: round.id,
      sessionId,
      tender: "card",
      amount: (amountMinor / 100).toFixed(2),
      idempotencyKey,
    }]);
    if (recorded?.ok === false) return refused(recorded.reason || "payment_failed");
    return { ok: true, billId: round.id, paymentCaptured: false, guestPayments: false, simulated: true };
  });
}

async function seatCheckout(deps, checkout, key) {
  const host = HOSTS[checkout.branch_id];
  const waiter = checkout.branch_id === "khobar" ? "waiter.khobar@nac.test" : null;
  const cashier = checkout.branch_id === "khobar" ? "cashier.khobar@nac.test" : null;
  if (!host || !waiter || !cashier) return refused("branch_forbidden");
  const prepared = await deps.withStaff(host, checkout.branch_id, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [`guest:${checkout.table_id}`]);
    const current = (await client.query("select * from restaurant_guest_checkouts where id = $1 for update", [checkout.id])).rows[0];
    const unsettled = (await client.query(
      "select * from restaurant_guest_checkout_lines where checkout_id = $1 and settled_at is null order by id",
      [checkout.id],
    )).rows;
    if (current.session_id && !unsettled.length) {
      return { done: { ok: true, idempotent: true, sessionId: current.session_id, paymentCaptured: false, guestPayments: false, simulated: true } };
    }
    if (current.session_id && unsettled.length) {
      const fresh = unsettled.filter((line) => !line.claim_key);
      const groups = new Map();
      for (const line of (fresh.length ? fresh : unsettled)) {
        const key = fresh.length ? paymentKeyFor(fresh) : line.claim_key;
        const group = groups.get(key) || [];
        group.push(line);
        groups.set(key, group);
      }
      if (fresh.length) {
        const key = paymentKeyFor(fresh);
        await client.query(
          "update restaurant_guest_checkout_lines set claim_key = $2 where id = any($1::text[]) and claim_key is null and settled_at is null",
          [fresh.map((line) => line.id), key],
        );
      }
      return {
        rounds: [...groups.entries()].map(([payKey, lines]) => ({
          current,
          lines,
          gross: lines.reduce((sum, line) => sum + Number(line.line_minor), 0),
          payKey,
        })),
      };
    }
    const snap = await deps.snapshot(client, checkout.branch_id);
    const rules = await policy(client, checkout.branch_id);
    const view = describe({ snap, policy: rules }, checkout.table_id);
    const hold = current.hold_until ? new Date(current.hold_until).getTime() : 0;
    const ours = current.payment_status === "captured_unconfirmed" || (hold > Date.now() && current.idempotency_key === key);
    if (!ours && view.availability !== "available") return refused(view.availability === "occupied" ? "table_claimed" : `table_${view.availability}`);
    const competing = (await client.query(
      `select id from restaurant_guest_checkouts
       where branch_id = $1 and table_id = $2 and id <> $3 and hold_until > now() and session_id is null`,
      [checkout.branch_id, checkout.table_id, checkout.id],
    )).rows[0];
    if (competing && !ours) return refused("table_claimed");
    const lines = (await client.query(
      "select * from restaurant_guest_checkout_lines where checkout_id = $1 order by id",
      [checkout.id],
    )).rows;
    if (!lines.length) return refused("basket_empty");
    const gross = lines.reduce((sum, line) => sum + Number(line.line_minor), 0);
    if (!Number.isInteger(gross) || gross <= 0) return refused("price_unconfigured");
    await client.query(
      `update restaurant_guest_checkouts
       set hold_until = now() + ($2 || ' seconds')::interval, idempotency_key = $3, amount_minor = $4
       where id = $1`,
      [checkout.id, String(rules.hold_seconds || 180), key, gross],
    );
    if (deps.interrupt && current.payment_status !== "captured_unconfirmed") {
      await client.query(
        "update restaurant_guest_checkouts set payment_status = 'captured_unconfirmed', status = 'reconciling' where id = $1",
        [checkout.id],
      );
      return { done: { ok: false, reason: "confirmation_interrupted", recoverable: true, paymentCaptured: false, guestPayments: false, simulated: true } };
    }
    return { current, lines, gross, view };
  });
  if (prepared?.ok === false) return prepared;
  if (prepared.done) return prepared.done;
  if (prepared.rounds) {
    let grossMinor = 0;
    for (const round of prepared.rounds) {
      const added = await deps.withStaff(waiter, checkout.branch_id, async (client) => {
        for (const line of round.lines) {
          const saved = await deps.act(client, waiter, "addItem", [round.current.session_id, {
            itemId: line.item_id,
            quantity: line.quantity,
            modifierIds: line.modifier_ids || [],
            note: line.note,
            clientKey: `guest:${line.id}`,
          }]);
          if (saved?.ok === false) return refused(saved.reason || "item_not_added");
        }
        return { ok: true };
      });
      if (added.ok === false) return added;
      const paid = await paySessionBill(deps, cashier, checkout.branch_id, round.current.session_id, round.gross, round.payKey);
      if (paid.ok === false) return paid;
      await deps.withStaff(host, checkout.branch_id, (client) => client.query(
        "update restaurant_guest_checkout_lines set settled_at = now() where id = any($1::text[]) and claim_key = $2",
        [round.lines.map((line) => line.id), round.payKey],
      ));
      grossMinor += round.gross;
    }
    await deps.withStaff(host, checkout.branch_id, (client) => client.query(
      "update restaurant_guest_checkouts set payment_status = 'confirmed', idempotency_key = $2, amount_minor = $3 where id = $1",
      [checkout.id, key, grossMinor],
    ));
    return {
      ok: true,
      sessionId: prepared.rounds[0].current.session_id,
      additional: true,
      grossMinor,
      simulated: true,
      paymentCaptured: false,
      guestPayments: false,
      sessionClosed: false,
      receipt: "Simulated receipt. This is not a Saudi tax invoice.",
    };
  }
  const { current, lines, gross, view } = prepared;
  const seatedParty = await deps.withStaff(host, checkout.branch_id, async (client) => {
    const guest = (await client.query(
      "select * from restaurant_create_guest($1, $2, $3)",
      [checkout.branch_id, current.guest_name, null],
    )).rows[0];
    const now = new Date();
    const reservation = (await client.query(
      "select * from restaurant_create_reservation($1, $2, $3, $4)",
      [guest.id, current.party_size, now.toISOString().slice(0, 10), now.toTimeString().slice(0, 5)],
    )).rows[0];
    return deps.act(client, host, "seatParty", [reservation.id, checkout.table_id, []]);
  });
  if (seatedParty?.ok === false || !seatedParty?.sessionId) return refused(seatedParty?.reason || "seat_failed");
  const joinCode = newCode();
  await deps.withStaff(host, checkout.branch_id, (client) => client.query(
    `update restaurant_guest_checkouts
     set session_id = $2, status = 'seated', join_code_hash = $3, hold_until = null,
         join_code_expires_at = now() + interval '24 hours'
     where id = $1 and session_id is null`,
    [checkout.id, seatedParty.sessionId, hash(joinCode)],
  ));
  const ordered = await deps.withStaff(waiter, checkout.branch_id, async (client) => {
    for (const line of lines) {
      const added = await deps.act(client, waiter, "addItem", [seatedParty.sessionId, {
        itemId: line.item_id,
        quantity: line.quantity,
        modifierIds: line.modifier_ids || [],
        note: line.note,
        clientKey: `guest:${line.id}`,
      }]);
      if (added?.ok === false) return refused(added.reason || "item_not_added");
    }
    return { ok: true };
  });
  if (ordered.ok === false) return ordered;
  const firstKey = paymentKeyFor(lines);
  await deps.withStaff(host, checkout.branch_id, (client) => client.query(
    "update restaurant_guest_checkout_lines set claim_key = $2 where checkout_id = $1 and claim_key is null and settled_at is null",
    [checkout.id, firstKey],
  ));
  const paid = await paySessionBill(deps, cashier, checkout.branch_id, seatedParty.sessionId, gross, firstKey);
  if (paid.ok === false) return paid;
  await deps.withStaff(host, checkout.branch_id, (client) => client.query(
    "update restaurant_guest_checkout_lines set settled_at = now() where checkout_id = $1 and claim_key = $2 and settled_at is null",
    [checkout.id, firstKey],
  ));
  return deps.withStaff(host, checkout.branch_id, async (client) => {
    await client.query(
      "update restaurant_guest_checkouts set payment_status = 'confirmed' where id = $1",
      [checkout.id],
    );
    const label = view.table?.label || checkout.table_id;
    await publishEvent(client, {
      branchId: checkout.branch_id,
      kind: "guest_seated",
      tableId: checkout.table_id,
      sessionId: seatedParty.sessionId,
      dedupeKey: `guest_seated:${seatedParty.sessionId}`,
      payload: { source: "guest_qr", partySize: current.party_size, tableLabel: label, simulated: true },
    });
    await publishEvent(client, {
      branchId: checkout.branch_id,
      kind: "payment_completed",
      tableId: checkout.table_id,
      sessionId: seatedParty.sessionId,
      dedupeKey: `payment_completed:guest:${checkout.id}`,
      payload: { simulated: true, grossMinor: gross },
    });
    await publishEvent(client, {
      branchId: checkout.branch_id,
      kind: "guest_order_placed",
      tableId: checkout.table_id,
      sessionId: seatedParty.sessionId,
      dedupeKey: `guest_order_placed:${checkout.id}`,
      payload: { tableLabel: label, lines: lines.length, simulated: true },
    });
    return {
      ok: true,
      sessionId: seatedParty.sessionId,
      orderId: seatedParty.orderId,
      tableLabel: label,
      grossMinor: gross,
      joinCode,
      simulated: true,
      paymentCaptured: false,
      guestPayments: false,
      receipt: "Simulated receipt. This is not a Saudi tax invoice.",
    };
  });
}

export async function guestSelf(pathname, body, deps) {
  const remote = deps.remoteAddress || "local";
  if (pathname === "/guest/self/table") {
    if (limited(`table:${remote}`, 40)) return refused("rate_limited");
    const found = (await deps.pool.query("select * from restaurant_lookup_table_code($1)", [String(body.code || "")])).rows[0];
    if (!found) return refused("qr_invalid");
    if (found.status !== "active") return refused("qr_revoked");
    const bundle = await floor(deps, found.branch_id);
    if (!bundle) return refused("branch_forbidden");
    const view = describe(bundle, found.table_id);
    return {
      ok: true,
      branchId: found.branch_id,
      tableId: found.table_id,
      label: view.table?.label || null,
      availability: view.availability,
      paymentCaptured: false,
      guestPayments: false,
      guestOrdering: false,
      physicalPresenceVerified: false,
    };
  }

  if (pathname === "/guest/self/welcome") {
    if (limited(`welcome:${remote}:${body.code}`, 12)) return refused("rate_limited");
    const found = (await deps.pool.query("select * from restaurant_lookup_table_code($1)", [String(body.code || "")])).rows[0];
    if (!found || found.status !== "active") return refused(found ? "qr_revoked" : "qr_invalid");
    const name = String(body.name || "").trim().slice(0, 40);
    const party = Number(body.partySize);
    const language = body.language === "ar" ? "ar" : "en";
    if (!name || !Number.isInteger(party) || party < 1 || party > 20) return refused("guest_details_invalid");
    const email = HOSTS[found.branch_id];
    if (!email) return refused("branch_forbidden");
    return deps.withStaff(email, found.branch_id, async (client) => {
      const snap = await deps.snapshot(client, found.branch_id);
      const rules = await policy(client, found.branch_id);
      const view = describe({ snap, policy: rules }, found.table_id);
      if (view.availability !== "available") return refused(`table_${view.availability}`, { availability: view.availability });
      const token = randomBytes(24).toString("hex");
      const id = `checkout-${randomBytes(8).toString("hex")}`;
      await client.query(
        `insert into restaurant_guest_checkouts
          (id, branch_id, table_id, token_hash, guest_name, phone_hash, party_size, language, marketing_consent, status, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'browsing', now() + interval '30 minutes')`,
        [id, found.branch_id, found.table_id, hash(token), name, body.phone ? hash(String(body.phone)) : null, party, language, body.marketingConsent === true],
      );
      return {
        ok: true,
        token,
        label: view.table?.label || null,
        branchId: found.branch_id,
        expiresInMinutes: 30,
        paymentCaptured: false,
        guestPayments: false,
        physicalPresenceVerified: false,
        profileDisclosed: false,
      };
    });
  }

  if (pathname === "/guest/self/line" || pathname === "/guest/self/quote" || pathname === "/guest/self/confirm" || pathname === "/guest/self/track" || pathname === "/guest/self/assist" || pathname === "/guest/self/attach") {
    const checkout = await loadCheckout(deps.pool, body.token);
    if (!checkout) return refused("guest_access_invalid");
    if (checkout.expires_at && new Date(checkout.expires_at).getTime() < Date.now() && !checkout.session_id) return refused("guest_access_expired");
    const email = HOSTS[checkout.branch_id];
    if (!email) return refused("branch_forbidden");
    if (pathname === "/guest/self/line") {
      if (limited(`line:${checkout.id}`, 40)) return refused("rate_limited");
      const item = resolveItem(deps.menu, body);
      if (!item) return refused("item_not_in_menu");
      const modifiers = resolveModifiers(item, body, deps.addonById, deps.addonIdsByItem);
      if (modifiers.ok === false) return modifiers;
      const name = item.name_en || item.name;
      const quantity = Number(body.quantity || 1);
      const minor = deps.lineMinor(name, quantity, modifiers.ids);
      if (minor == null) return refused("price_unconfigured");
      const offered = body.price ?? body.unitMinor ?? body.lineMinor;
      if (offered != null && offered !== "" && Math.round(Number(offered)) !== minor) return refused("price_mismatch");
      const key = body.clientKey ? String(body.clientKey).slice(0, 80) : "";
      return deps.withStaff(email, checkout.branch_id, async (client) => {
        if (key) {
          const existing = (await client.query(
            "select id from restaurant_guest_checkout_lines where checkout_id = $1 and client_key = $2",
            [checkout.id, key],
          )).rows[0];
          if (existing) return { ok: true, idempotent: true, paymentCaptured: false };
        }
        await client.query(
          `insert into restaurant_guest_checkout_lines
            (id, checkout_id, item_id, item_name, quantity, modifier_ids, note, line_minor, client_key)
           values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
          [`line-${randomBytes(6).toString("hex")}`, checkout.id, item.id, name, quantity, JSON.stringify(modifiers.ids), body.note ? String(body.note).slice(0, 140) : null, minor, key || null],
        );
        return { ok: true, lineMinor: minor, paymentCaptured: false, guestPayments: false };
      });
    }
    if (pathname === "/guest/self/quote") {
      return deps.withStaff(email, checkout.branch_id, (client) => quoteFor(client, checkout, checkout.party_size));
    }
    if (pathname === "/guest/self/confirm") {
      const key = String(body.idempotencyKey || "").slice(0, 80);
      if (!key) return refused("idempotency_key_required");
      if (body.simulate === "fail") return refused("payment_failed");
      if (body.simulate === "cancel") return refused("payment_cancelled");
      const prior = checkout.idempotency_key === key && checkout.session_id
        ? { ok: true, idempotent: true, sessionId: checkout.session_id, paymentCaptured: false, guestPayments: false, simulated: true }
        : null;
      if (prior) return prior;
      return seatCheckout({ ...deps, interrupt: body.simulate === "interrupt" }, checkout, key);
    }
    if (pathname === "/guest/self/attach") {
      const found = (await deps.pool.query("select * from restaurant_lookup_table_code($1)", [String(body.code || "")])).rows[0];
      if (!found || found.branch_id !== checkout.branch_id) return refused("session_mismatch");
      const bundle = await floor(deps, checkout.branch_id);
      const table = bundle.snap.state.tables.find((row) => row.id === found.table_id);
      const same = checkout.session_id && (table?.sessionId === checkout.session_id || table?.id === checkout.table_id);
      if (!same) return refused("session_mismatch");
      return { ok: true, sessionId: checkout.session_id, tableLabel: table?.label || null, paymentCaptured: false };
    }
    if (pathname === "/guest/self/track") {
      return deps.withStaff(email, checkout.branch_id, async (client) => {
        const quote = await quoteFor(client, checkout, checkout.party_size);
        const snap = checkout.session_id ? await deps.snapshot(client, checkout.branch_id) : null;
        const order = snap?.state?.orders?.find((row) => row.sessionId === checkout.session_id);
        const items = (order?.items || []).map((item) => ({
          name: item.name,
          status: item.status === "served" ? "served" : item.status === "ready" ? "ready" : item.status === "preparing" ? "preparing" : "confirmed",
        }));
        const assists = (await client.query(
          `select a.id, a.kind, a.status, a.created_at, t.status as task_status,
                  exists (
                    select 1 from restaurant_events e
                    join restaurant_notifications n on n.event_id = e.id
                    where e.dedupe_key = 'assist:' || $1 || ':' || a.kind || ':' || a.id
                      and n.acked_at is not null
                  ) as acked
           from restaurant_guest_assists a
           left join restaurant_tasks t on t.id = 'task-' || a.id
           where a.checkout_id = $1
           order by a.created_at`,
          [checkout.id],
        )).rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          status: row.task_status === "completed" ? "completed"
            : row.acked ? "acknowledged"
              : row.status === "submitted" && Date.now() - new Date(row.created_at).getTime() > ESCALATE_MS ? "escalated"
                : row.status,
        }));
        const receipts = (snap?.state?.payments || [])
          .filter((row) => row.billId === `bill:${checkout.session_id}`)
          .map((row) => ({
            amountMinor: row.amountMinor,
            recordedAt: row.recordedAt,
            simulated: true,
            receipt: "Simulated receipt. This is not a Saudi tax invoice.",
          }));
        const table = snap?.state?.tables?.find((row) => row.id === checkout.table_id);
        const timeline = checkout.session_id ? (await client.query(
          `select kind, created_at from restaurant_events
           where branch_id = $1 and session_id = $2
           order by created_at`,
          [checkout.branch_id, checkout.session_id],
        )).rows.map((row) => ({ kind: row.kind, at: row.created_at })) : [];
        return {
          ...quote,
          sessionId: checkout.session_id,
          tableLabel: table?.label || null,
          paymentStatus: checkout.payment_status,
          items,
          assists,
          receipts,
          timeline,
          sessionClosed: snap?.state?.sessions?.find((row) => row.id === checkout.session_id)?.status === "closed",
          simulated: true,
        };
      });
    }
    if (pathname === "/guest/self/assist") {
      if (!checkout.session_id) return refused("session_required");
      const kind = String(body.kind || "");
      const allowed = new Set(["waiter", "water", "cutlery", "napkins", "cleaning", "manager", "bill"]);
      if (!allowed.has(kind)) return refused("task_kind_unknown");
      if (limited(`assist:${checkout.id}`, 12)) return refused("rate_limited");
      return deps.withStaff(email, checkout.branch_id, async (client) => {
        const recent = (await client.query(
          `select id, status from restaurant_guest_assists
           where checkout_id = $1 and kind = $2 and created_at > now() - interval '2 minutes'
           order by created_at desc limit 1`,
          [checkout.id, kind],
        )).rows[0];
        if (recent) return { ok: true, duplicate: true, id: recent.id, status: recent.status, paymentCaptured: false };
        const id = `assist-${randomBytes(6).toString("hex")}`;
        await client.query(
          "insert into restaurant_guest_assists (id, checkout_id, kind, status) values ($1, $2, $3, 'submitted')",
          [id, checkout.id, kind],
        );
        const eventKind = kind === "cleaning" ? "table_cleaning_requested" : kind === "bill" ? "bill_requested" : kind === "manager" ? "manager_requested" : "guest_assistance";
        await publishEvent(client, {
          branchId: checkout.branch_id,
          kind: eventKind,
          tableId: checkout.table_id,
          sessionId: checkout.session_id,
          dedupeKey: `assist:${checkout.id}:${kind}:${id}`,
          payload: { kind, source: "guest", simulated: true },
        });
        if (kind === "cleaning") {
          await client.query(
            `insert into restaurant_tasks
              (id, branch_id, kind, status, priority, requester_email, location, table_id, notes)
             values ($1, $2, 'clean_table', 'requested', 'normal', $3, $4, $5, 'Guest requested cleaning')`,
            [`task-${id}`, checkout.branch_id, `guest:${checkout.id}`, "Guest table", checkout.table_id],
          );
        }
        return { ok: true, id, status: "submitted", paymentCaptured: false };
      });
    }
  }

  if (pathname === "/guest/self/join") {
    if (limited(`join:${remote}`, 12)) return refused("rate_limited");
    const row = (await deps.pool.query("select * from restaurant_lookup_guest_join($1)", [hash(String(body.code || ""))])).rows[0];
    if (!row?.session_id) return refused("invitation_invalid");
    const name = String(body.name || "").trim().slice(0, 40);
    if (!name) return refused("guest_details_invalid");
    const email = HOSTS[row.branch_id];
    const token = randomBytes(24).toString("hex");
    const id = `checkout-${randomBytes(8).toString("hex")}`;
    await deps.withStaff(email, row.branch_id, (client) => client.query(
      `insert into restaurant_guest_checkouts
        (id, branch_id, table_id, token_hash, guest_name, party_size, language, status, session_id, payment_status, expires_at)
       values ($1, $2, $3, $4, $5, $6, 'en', 'joined', $7, 'joined', now() + interval '30 minutes')`,
      [id, row.branch_id, row.table_id, hash(token), name, row.party_size, row.session_id],
    ));
    return { ok: true, token, sessionId: row.session_id, paymentCaptured: false, profileDisclosed: false, physicalPresenceVerified: false };
  }

  return refused("not_found");
}

export async function qrAdmin(client, session, body, pageOrigin) {
  const duties = (await client.query(
    "select duty from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2",
    [session.email, session.branchId],
  )).rows.map((row) => row.duty);
  if (!duties.includes("manager") && !duties.includes("supervisor")) return refused("role_forbidden");
  const action = body.action || "list";
  if (action === "suspend" || action === "resume") {
    await client.query(
      `insert into restaurant_guest_branch_policy (branch_id, ordering_suspended)
       values ($1, $2)
       on conflict (branch_id) do update set ordering_suspended = excluded.ordering_suspended`,
      [session.branchId, action === "suspend"],
    );
  }
  if (action === "revoke" || action === "rotate") {
    const tableId = String(body.tableId || "");
    if (action === "revoke") {
      await client.query(
        "update restaurant_table_codes set status = 'revoked' where branch_id = $1 and table_id = $2",
        [session.branchId, tableId],
      );
    } else {
      await client.query(
        `insert into restaurant_table_codes (branch_id, table_id, public_code, status)
         values ($1, $2, $3, 'active')
         on conflict (branch_id, table_id) do update set public_code = excluded.public_code, status = 'active'`,
        [session.branchId, tableId, newCode()],
      );
    }
  }
  const tables = (await client.query(
    "select id, label from restaurant_tables where branch_id = $1 and active = true and removed_at is null order by label",
    [session.branchId],
  )).rows;
  for (const table of tables) {
    await client.query(
      `insert into restaurant_table_codes (branch_id, table_id, public_code)
       values ($1, $2, $3)
       on conflict (branch_id, table_id) do nothing`,
      [session.branchId, table.id, newCode()],
    );
  }
  const codes = (await client.query(
    `select c.table_id, c.public_code, c.status, t.label
     from restaurant_table_codes c
     join restaurant_tables t on t.id = c.table_id and t.branch_id = c.branch_id
     where c.branch_id = $1
     order by t.label`,
    [session.branchId],
  )).rows;
  const flags = await policy(client, session.branchId);
  const listed = [];
  for (const row of codes) {
    const url = row.status === "active" ? `${origin(pageOrigin)}${row.public_code}` : null;
    const svg = url ? await QRCode.toString(url, { type: "svg", margin: 1, width: 280, errorCorrectionLevel: "M" }) : null;
    listed.push({
      tableId: row.table_id,
      label: row.label,
      status: row.status,
      url,
      svg,
      localDemo: true,
    });
  }
  listed.sort((left, right) => {
    const a = Number(left.label);
    const b = Number(right.label);
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return a - b;
    return String(left.label).localeCompare(String(right.label));
  });
  if (action === "verify") {
    const match = listed.find((row) => row.url && row.url.endsWith(String(body.code || "")));
    return {
      ok: Boolean(match && match.status === "active"),
      tableId: match?.tableId || null,
      label: match?.label || null,
      localDemo: true,
      reason: match ? null : "qr_invalid",
      paymentCaptured: false,
    };
  }
  if (action === "png") {
    const match = listed.find((row) => row.tableId === body.tableId && row.url);
    if (!match) return refused("qr_invalid");
    const png = await QRCode.toBuffer(match.url, { type: "png", width: 512, margin: 1, errorCorrectionLevel: "M" });
    return { ok: true, tableId: match.tableId, label: match.label, png: png.toString("base64"), localDemo: true, paymentCaptured: false };
  }
  return {
    ok: true,
    suspended: flags.ordering_suspended,
    paymentCaptured: false,
    guestPayments: false,
    localDemo: true,
    codes: listed,
  };
}

export const GUEST_HOLD_MS = HOLD_MS;
export const GUEST_ASSIST_REPEAT_MS = ASSIST_REPEAT_MS;

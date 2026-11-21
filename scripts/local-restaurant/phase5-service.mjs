import { randomBytes } from "node:crypto";
import { serviceStep } from "../../src/restaurant/pro/phase4.js";
import { remakeRequest } from "../../src/restaurant/pro/operations.js";
import { stageOpenCheck, stagePreviousVisit } from "../../src/restaurant/pro/phase5.js";

const MANAGER = new Set(["manager", "administrator"]);
const KITCHEN = new Set(["kitchen", "manager", "administrator"]);
const FLOOR = new Set(["runner", "waiter", "kitchen", "manager", "administrator"]);
const CASHIER = new Set(["cashier", "manager", "administrator"]);
const MONEY = ["line_minor", "unit_minor", "base_unit_minor", "tax_minor"];

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

function reasonFrom(error) {
  const text = String(error?.message || "service_failed");
  const known = text.split("\n")[0].replace(/^error:\s*/i, "").trim();
  return known.slice(0, 80) || "service_failed";
}

function moneySame(before, after) {
  return MONEY.every((column) => before?.[column] === after?.[column]);
}

function productsFrom(body) {
  return (Array.isArray(body?.products) ? body.products : []).map((row) => ({
    itemId: clean(row?.itemId || row?.id, 80),
    name: clean(row?.name, 120),
    unitMinor: Number.isInteger(row?.unitMinor) ? row.unitMinor : null,
    available: row?.available !== false && row?.unavailable !== true,
    allergens: Array.isArray(row?.allergens) ? row.allergens : [],
    modifiers: (Array.isArray(row?.modifiers) ? row.modifiers : []).map((modifier) => ({
      id: modifier?.id || null,
      name: clean(modifier?.name, 80),
      unitMinor: Number.isInteger(modifier?.unitMinor) ? modifier.unitMinor : null,
    })),
  }));
}

function lineFromRow(row, product) {
  const snapshot = Array.isArray(row.modifier_snapshot) ? row.modifier_snapshot : [];
  const allergens = product?.allergens || [];
  const alert = String(row.allergy_alert || "");
  const note = String(row.note || "").trim();
  const instructions = alert && !note.toLowerCase().startsWith("allergy:")
    ? `Allergy: ${alert}${note ? `. ${note}` : ""}`.slice(0, 140)
    : note.slice(0, 140);
  return {
    itemId: row.catalogue_item_id,
    name: row.item_name,
    quantity: row.quantity,
    unitMinor: Number.isInteger(row.unit_minor) ? row.unit_minor : null,
    status: row.status,
    held: false,
    modifiers: snapshot.map((modifier) => ({
      id: modifier?.id || null,
      name: modifier?.name || null,
      unitMinor: Number.isInteger(modifier?.unitMinor) ? modifier.unitMinor : null,
    })),
    course: row.course_source === "recorded" ? row.course : null,
    seat: null,
    instructions,
    orderId: row.order_id,
    allergenConflict: Boolean(alert && allergens.some((tag) => alert.toLowerCase().includes(String(tag).toLowerCase()))),
  };
}

async function openCheck(client, branchId, sessionId) {
  return (await client.query(
    `select s.id, s.status, r.guest_id
     from restaurant_sessions s
     left join restaurant_reservations r on r.id = s.reservation_id
     where s.id = $1 and s.branch_id = $2`,
    [sessionId, branchId],
  )).rows[0] || null;
}

async function sentLines(client, branchId, sessionId) {
  return (await client.query(
    `select i.id, i.order_id, i.catalogue_item_id, i.item_name, i.quantity, i.unit_minor, i.line_minor,
            i.status, i.modifier_snapshot, i.course, i.course_source, i.note, i.allergy_alert, i.channel_name
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     where o.session_id = $1 and i.branch_id = $2`,
    [sessionId, branchId],
  )).rows;
}

async function stageDrafts(client, session, sessionId, plan) {
  const beforeItems = (await client.query(
    `select count(*)::int as rows from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     where o.session_id = $1 and i.branch_id = $2`,
    [sessionId, session.branchId],
  )).rows[0].rows;
  for (const line of plan.staged) {
    const clientKey = `repeat-${randomBytes(6).toString("hex")}`;
    line.clientKey = clientKey;
    await client.query(
      `insert into restaurant_waiter_drafts
        (id, branch_id, session_id, client_key, item_id, item_name, quantity, modifier_ids, instructions, course, held, unit_minor, seat_number)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11,$12)`,
      [
        `draft-${randomBytes(6).toString("hex")}`,
        session.branchId,
        sessionId,
        clientKey,
        line.itemId,
        line.name,
        line.quantity,
        line.modifiers.map((modifier) => modifier.id).filter(Boolean),
        line.instructions || null,
        line.course,
        line.unitMinor,
        line.seat,
      ],
    );
  }
  const afterItems = (await client.query(
    `select count(*)::int as rows from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     where o.session_id = $1 and i.branch_id = $2`,
    [sessionId, session.branchId],
  )).rows[0].rows;
  return {
    ...plan,
    sent: false,
    orderItemsInserted: afterItems - beforeItems,
    financialWrites: 0,
  };
}

async function repeatOpenCheck(client, session, body) {
  const sessionId = clean(body.sessionId, 80);
  const open = await openCheck(client, session.branchId, sessionId);
  if (!open || open.status !== "open") return { ok: false, reason: "session_not_open", sent: false, financialWrites: 0 };
  const products = productsFrom(body);
  const rows = await sentLines(client, session.branchId, sessionId);
  const channels = rows.map((row) => ({ id: row.id, channelName: row.channel_name }));
  const plan = stageOpenCheck({
    lines: rows.map((row) => lineFromRow(row, products.find((product) => product.itemId === row.catalogue_item_id))),
    products,
  });
  const saved = await stageDrafts(client, session, sessionId, plan);
  const after = await sentLines(client, session.branchId, sessionId);
  const channelChanged = channels.some((row) => after.find((item) => item.id === row.id)?.channel_name !== row.channelName);
  return { ...saved, channelBackfill: channelChanged ? 1 : 0 };
}

async function repeatPreviousVisit(client, session, body) {
  const sessionId = clean(body.sessionId, 80);
  const open = await openCheck(client, session.branchId, sessionId);
  if (!open || open.status !== "open") return { ok: false, reason: "session_not_open", sent: false, financialWrites: 0 };
  if (!open.guest_id) {
    return { ok: false, reason: "guest_not_seated", message: "No guest is seated on this check.", staged: [], sent: false, financialWrites: 0 };
  }
  const prior = (await client.query(
    `select o.id
     from restaurant_orders o
     join restaurant_sessions s on s.id = o.session_id
     join restaurant_reservations r on r.id = s.reservation_id
     where r.guest_id = $1 and r.branch_id = $2 and s.id <> $3`,
    [open.guest_id, session.branchId, sessionId],
  )).rows.map((row) => row.id);
  if (!prior.length) {
    return stagePreviousVisit({ guestId: open.guest_id, priorOrderIds: [], lines: [], products: [] });
  }
  const rows = (await client.query(
    `select i.id, i.order_id, i.catalogue_item_id, i.item_name, i.quantity, i.unit_minor, i.line_minor,
            i.status, i.modifier_snapshot, i.course, i.course_source, i.note, i.allergy_alert, i.channel_name
     from restaurant_order_items i
     where i.order_id = any($1::text[]) and i.branch_id = $2`,
    [prior, session.branchId],
  )).rows;
  const products = productsFrom(body);
  const plan = stagePreviousVisit({
    guestId: open.guest_id,
    priorOrderIds: prior,
    lines: rows.map((row) => lineFromRow(row, products.find((product) => product.itemId === row.catalogue_item_id))),
    products,
  });
  if (!plan.ok) return plan;
  return stageDrafts(client, session, sessionId, plan);
}

async function moneyRow(client, itemId, branchId) {
  return (await client.query(
    `select i.status, i.collected_at, i.delivered_at, i.line_minor, i.unit_minor, i.base_unit_minor, i.tax_minor,
            b.finalized_at
     from restaurant_order_items i
     left join restaurant_bills b on b.id = i.bill_id
     where i.id = $1 and i.branch_id = $2`,
    [itemId, branchId],
  )).rows[0] || null;
}

async function expediteItem(client, session, body) {
  const step = clean(body.step, 20);
  const kitchenStep = step === "accept" || step === "prepare" || step === "ready" || step === "recall" || step === "remake";
  if (!(kitchenStep ? KITCHEN : FLOOR).has(session.role)) {
    return { ok: false, reason: "service_step_not_authorized", financialWrites: 0 };
  }
  const item = await moneyRow(client, body.itemId, session.branchId);
  if (!item) return { ok: false, reason: "item_not_found", financialWrites: 0 };
  const decision = serviceStep({
    status: item.status,
    collectedAt: item.collected_at,
    deliveredAt: item.delivered_at,
    finalized: Boolean(item.finalized_at),
    step,
  });
  if (!decision.ok) return { ...decision, financialWrites: 0 };
  await client.query("savepoint phase5_expedite");
  try {
    if (step === "remake") {
      const request = remakeRequest({ itemId: body.itemId, reason: body.reason });
      if (!request.ok) {
        await client.query("rollback to savepoint phase5_expedite");
        return { ...request, financialWrites: 0, createsRevenue: false };
      }
      await client.query(
        `insert into restaurant_remakes (id, branch_id, item_id, reason, created_by, amount_minor)
         values ($1, $2, $3, $4, $5, 0)`,
        [`remake-${randomBytes(8).toString("hex")}`, session.branchId, String(body.itemId), request.reason, session.email],
      );
    } else if (step === "collect") {
      const marked = await client.query(
        `update restaurant_order_items
         set collected_at = now(), collected_by = $3
         where id = $1 and branch_id = $2 and status = 'ready' and collected_at is null
         returning id`,
        [body.itemId, session.branchId, session.email],
      );
      if (!marked.rowCount) {
        await client.query("rollback to savepoint phase5_expedite");
        return { ok: false, reason: "collection_not_recorded", financialWrites: 0 };
      }
    } else if (step === "deliver") {
      await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
      await client.query("select restaurant_set_item_status($1, 'served')", [body.itemId]);
      await client.query(
        `update restaurant_order_items set delivered_at = now(), delivered_by = $3
         where id = $1 and branch_id = $2 and delivered_at is null`,
        [body.itemId, session.branchId, session.email],
      );
    } else if (step === "recall") {
      const recalled = await client.query(
        `update restaurant_order_items
         set status = 'queued', status_at = now()
         where id = $1 and branch_id = $2 and collected_at is null and status = any($3::text[])
         returning id`,
        [body.itemId, session.branchId, ["accepted", "preparing", "ready"]],
      );
      if (!recalled.rowCount) {
        await client.query("rollback to savepoint phase5_expedite");
        return { ok: false, reason: "recall_not_allowed", financialWrites: 0 };
      }
    } else {
      await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
      await client.query("select restaurant_set_item_status($1, $2)", [body.itemId, decision.nextStatus]);
    }
    const after = await moneyRow(client, body.itemId, session.branchId);
    if (!moneySame(item, after)) {
      await client.query("rollback to savepoint phase5_expedite");
      return { ok: false, reason: "money_changed", financialWrites: 0 };
    }
    await client.query("release savepoint phase5_expedite");
    return {
      ...decision,
      financialWrites: 0,
      amountMinor: step === "remake" ? 0 : decision.amountMinor,
      createsRevenue: false,
      status: after.status,
    };
  } catch (error) {
    await client.query("rollback to savepoint phase5_expedite");
    return { ok: false, reason: reasonFrom(error), financialWrites: 0 };
  }
}

async function assignCatalogueStation(client, session, body) {
  if (!MANAGER.has(session.role)) {
    return { ok: false, reason: "station_route_restricted", financialWrites: 0, stationsInserted: 0 };
  }
  const itemId = clean(body.itemId || body.catalogueItemId, 80);
  if (!itemId || !body.stationId) {
    return { ok: false, reason: "station_not_recorded", financialWrites: 0, stationsInserted: 0 };
  }
  const before = (await client.query(
    "select count(*)::int as rows from restaurant_stations where branch_id = $1",
    [session.branchId],
  )).rows[0].rows;
  const station = (await client.query(
    "select id, code, name, active, branch_id from restaurant_stations where id = $1",
    [body.stationId],
  )).rows[0];
  if (!station || station.branch_id !== session.branchId || station.active !== true) {
    return { ok: false, reason: "station_not_recorded", financialWrites: 0, stationsInserted: 0 };
  }
  await client.query("savepoint phase5_station");
  try {
    await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
    await client.query("select restaurant_assign_item_station($1, $2, $3)", [session.branchId, itemId, station.id]);
    await client.query("release savepoint phase5_station");
  } catch (error) {
    await client.query("rollback to savepoint phase5_station");
    return { ok: false, reason: reasonFrom(error), financialWrites: 0, stationsInserted: 0 };
  }
  const after = (await client.query(
    "select count(*)::int as rows from restaurant_stations where branch_id = $1",
    [session.branchId],
  )).rows[0].rows;
  return {
    ok: true,
    stationId: station.id,
    stationCode: station.code,
    financialWrites: 0,
    stationsInserted: after - before,
  };
}

async function transferItem(client, session, body) {
  if (!CASHIER.has(session.role)) {
    return { ok: false, reason: "transfer_not_authorized", financialWrites: 0, duplicateCharge: false };
  }
  const before = await moneyRow(client, body.itemId, session.branchId);
  if (!before) return { ok: false, reason: "item_not_found", financialWrites: 0, duplicateCharge: false };
  const copiesBefore = (await client.query(
    "select count(*)::int as rows from restaurant_order_items where id = $1",
    [body.itemId],
  )).rows[0].rows;
  await client.query("savepoint phase5_transfer");
  let after;
  let copiesAfter;
  try {
    await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
    await client.query("select restaurant_transfer_item($1, $2, $3)", [body.itemId, body.targetBillId, body.reason]);
    after = await moneyRow(client, body.itemId, session.branchId);
    copiesAfter = (await client.query(
      "select count(*)::int as rows from restaurant_order_items where id = $1",
      [body.itemId],
    )).rows[0].rows;
    if (!moneySame(before, after) || copiesAfter !== copiesBefore) {
      await client.query("rollback to savepoint phase5_transfer");
      return { ok: false, reason: "duplicate_charge", financialWrites: 0, duplicateCharge: true };
    }
    await client.query("release savepoint phase5_transfer");
  } catch (error) {
    await client.query("rollback to savepoint phase5_transfer");
    return { ok: false, reason: reasonFrom(error), financialWrites: 0, duplicateCharge: false };
  }
  return { ok: true, financialWrites: 0, duplicateCharge: false, lineMinor: after.line_minor };
}

export async function handlePhase5Service(client, session, body) {
  if (!body || typeof body.action !== "string" || !session?.branchId) return null;
  if (body.action === "repeatOpenCheck") return repeatOpenCheck(client, session, body);
  if (body.action === "repeatPreviousVisit") return repeatPreviousVisit(client, session, body);
  if (body.action === "expediteItem") return expediteItem(client, session, body);
  if (body.action === "assignCatalogueStation" || body.action === "assignItemStation") {
    return assignCatalogueStation(client, session, body);
  }
  if (body.action === "transferItem") return transferItem(client, session, body);
  return null;
}

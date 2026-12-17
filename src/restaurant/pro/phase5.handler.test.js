import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

function loadLocalEnv() {
  const file = [
    "scripts/local-restaurant/.env",
    "/Users/raffiazarian/Desktop/nac-restaurant-integration/scripts/local-restaurant/.env",
  ].find((candidate) => {
    try {
      try { readFileSync("scripts/local-restaurant/.env"); } catch { return; }
      readFileSync(candidate);
      return true;
    } catch {
      return false;
    }
  });
  if (!file) return;
  readFileSync(file, "utf8").split("\n").forEach((line) => {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  });
}

async function money(client, itemId) {
  return (await client.query(
    "select status, line_minor, unit_minor, base_unit_minor, tax_minor, channel_name, collected_at, delivered_at from restaurant_order_items where id = $1",
    [itemId],
  )).rows[0];
}

test("phase 5 service handler rolls back and does not add a charge", async () => {
  loadLocalEnv();
  if (!process.env.LOCAL_DB_NAME) return;
  const { handlePhase5Service } = await import("../../../scripts/local-restaurant/phase5-service.mjs");
  const client = new pg.Client({
    host: "127.0.0.1",
    port: Number(process.env.LOCAL_DB_PORT || 54329),
    database: process.env.LOCAL_DB_NAME,
    user: "postgres",
    password: process.env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await client.connect();
  const guestId = randomUUID();
  const priorGuestReservation = randomUUID();
  const sessionId = `session-phase5-${guestId.slice(0, 8)}`;
  const priorSessionId = `session-phase5-prior-${guestId.slice(0, 8)}`;
  const orderId = `order-phase5-${guestId.slice(0, 8)}`;
  const priorOrderId = `order-phase5-prior-${guestId.slice(0, 8)}`;
  try {
    await client.query("begin");
    await client.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
    await client.query("select set_config('nac.branch', 'khobar', true)");
    await client.query("select set_config('nac.tenant', 'nac-local', true)");
    expect(await handlePhase5Service(client, { role: "manager", branchId: "khobar", email: "manager.khobar@nac.test" }, { action: "unknown" })).toBeNull();
    await client.query(
      `insert into restaurant_staff_grants (email, branch_id, role)
       values ('manager.khobar@nac.test', 'khobar', 'manager'),
              ('waiter.khobar@nac.test', 'khobar', 'waiter'),
              ('kitchen.khobar@nac.test', 'khobar', 'kitchen'),
              ('cashier.khobar@nac.test', 'khobar', 'cashier')
       on conflict (email, branch_id, role) do update set revoked_at = null`,
    );
    await client.query(
      `insert into restaurant_tables (id, branch_id, label, active)
       values ('fixture-phase5-table', 'khobar', 'Phase 5', true)
       on conflict (id) do nothing`,
    );
    await client.query(
      `insert into restaurant_stations (branch_id, code, name, active)
       values ('khobar', 'kitchen', 'Kitchen', true)
       on conflict (branch_id, code) do update set name = excluded.name, active = true`,
    );
    await client.query(
      `insert into restaurant_stations (branch_id, code, name, active)
       values ('khobar', 'grill', 'Grill', false)
       on conflict (branch_id, code) do update set active = false`,
    );
    const stationsBefore = (await client.query("select count(*)::int as rows from restaurant_stations where branch_id = 'khobar'")).rows[0].rows;
    const paymentsBefore = (await client.query("select count(*)::int as rows from restaurant_payments where branch_id = 'khobar'")).rows[0].rows;
    const table = (await client.query(
      `select t.id from restaurant_tables t
       where t.branch_id = 'khobar'
         and not exists (
           select 1 from restaurant_reservations r
           where r.table_id = t.id and r.status in ('booked', 'arrived', 'seated')
         )
       limit 1`,
    )).rows[0];
    expect(table?.id).toBeTruthy();
    const kitchen = (await client.query(
      "select id from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' and active = true",
    )).rows[0];
    const grill = (await client.query(
      "select id from restaurant_stations where branch_id = 'khobar' and code = 'grill' and active = false",
    )).rows[0];
    expect(kitchen?.id).toBeTruthy();
    await client.query("insert into restaurant_guests (id, branch_id, name) values ($1, 'khobar', 'Phase 5 Guest')", [guestId]);
    await client.query(
      `insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision)
       values ($1, 'khobar', $2, 2, 'seated', $3, 0)`,
      [priorGuestReservation, guestId, table.id],
    );
    await client.query(
      `insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status)
       values ($1, 'khobar', $2, $3, 'open')`,
      [sessionId, priorGuestReservation, table.id],
    );
    await client.query(
      "insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')",
      [orderId, sessionId],
    );
    await client.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
    const inserted = (await client.query(
      `select id, status, line_minor, channel_name from restaurant_submit_priced_item(
        $1, 'toast-phase5', 'French Toast', 1, null, null, 'toast-phase5',
        5900, $2::jsonb, 6300, 6300, 'SAR', null, $3)`,
      [orderId, JSON.stringify([{ id: "honey", name: "Extra honey", unitMinor: 400 }]), kitchen.id],
    )).rows[0];
    const same = (await client.query(
      `select id from restaurant_submit_priced_item(
        $1, 'olives-phase5', 'Olives', 1, null, null, 'olives-phase5',
        1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $2)`,
      [orderId, kitchen.id],
    )).rows[0];
    await client.query("update restaurant_order_items set channel_name = 'guest_qr' where id = $1", [inserted.id]);
    const manager = { role: "manager", branchId: "khobar", email: "manager.khobar@nac.test" };
    const products = [
      { itemId: "toast-phase5", name: "French Toast", unitMinor: 6200, available: true, modifiers: [{ id: "honey", name: "Extra honey", unitMinor: null }] },
      { itemId: "olives-phase5", name: "Olives", unitMinor: 1600, available: true, modifiers: [] },
    ];
    const repeated = await handlePhase5Service(client, manager, { action: "repeatOpenCheck", sessionId, products });
    expect(repeated.sent).toBe(false);
    expect(repeated.orderItemsInserted).toBe(0);
    expect(repeated.channelBackfill).toBe(0);
    expect(repeated.financialWrites).toBe(0);
    expect(repeated.staged.map((line) => line.itemId)).toEqual(["olives-phase5"]);
    expect(repeated.staged[0].unitMinor).toBe(1600);
    expect(repeated.confirmations[0]).toMatchObject({ itemId: "toast-phase5", usesPreviousPrice: false });
    expect(repeated.droppedModifiers.some((modifier) => modifier.reason === "no_price")).toBe(true);
    const draft = (await client.query(
      "select unit_minor, held from restaurant_waiter_drafts where session_id = $1",
      [sessionId],
    )).rows;
    expect(draft).toEqual([expect.objectContaining({ unit_minor: 1600, held: false })]);
    expect((await money(client, inserted.id)).channel_name).toBe("guest_qr");
    expect((await money(client, same.id)).channel_name).toBeNull();
    const noPrior = await handlePhase5Service(client, manager, { action: "repeatPreviousVisit", sessionId, products });
    expect(noPrior.reason).toBe("no_prior_order");

    const kitchenSession = { role: "kitchen", branchId: "khobar", email: "kitchen.khobar@nac.test" };
    const before = await money(client, same.id);
    if (before.status !== "queued") {
      await client.query("update restaurant_order_items set status = 'queued' where id = $1", [same.id]);
    }
    for (const step of ["accept", "prepare", "ready"]) {
      const moved = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step, itemId: same.id });
      expect(moved.financialWrites).toBe(0);
      expect(moved.ok).toBe(true);
    }
    const ready = await money(client, same.id);
    expect(ready.status).toBe("ready");
    expect(ready.line_minor).toBe(before.line_minor);
    expect(ready.unit_minor).toBe(before.unit_minor);
    const collected = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step: "collect", itemId: same.id });
    expect(collected).toMatchObject({ ok: true, financialWrites: 0 });
    const collectedAgain = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step: "collect", itemId: same.id });
    expect(collectedAgain.reason).toBe("already_collected");
    const delivered = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step: "deliver", itemId: same.id });
    expect(delivered).toMatchObject({ ok: true, nextStatus: "served", financialWrites: 0 });
    const deliveredAgain = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step: "deliver", itemId: same.id });
    expect(deliveredAgain.reason).toBe("already_delivered");
    const afterService = await money(client, same.id);
    expect(afterService.status).toBe("served");
    expect(afterService.line_minor).toBe(1600);
    expect(afterService.unit_minor).toBe(1600);
    expect(afterService.base_unit_minor).toBe(1600);

    await client.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    const recallItem = (await client.query(
      `select id from restaurant_submit_priced_item(
        $1, 'recall-phase5', 'Recall Dish', 1, null, null, 'recall-phase5',
        1000, '[]'::jsonb, 1000, 1000, 'SAR', null, $2)`,
      [orderId, kitchen.id],
    )).rows[0];
    await client.query("update restaurant_order_items set status = 'preparing' where id = $1", [recallItem.id]);
    const recalled = await handlePhase5Service(client, kitchenSession, { action: "expediteItem", step: "recall", itemId: recallItem.id });
    expect(recalled).toMatchObject({ ok: true, nextStatus: "queued", financialWrites: 0 });
    expect((await money(client, recallItem.id)).status).toBe("queued");
    expect((await money(client, recallItem.id)).line_minor).toBe(1000);
    const waiter = { role: "waiter", branchId: "khobar", email: "waiter.khobar@nac.test" };
    expect((await handlePhase5Service(client, waiter, { action: "expediteItem", step: "accept", itemId: recallItem.id })).reason).toBe("service_step_not_authorized");

    const remake = await handlePhase5Service(client, kitchenSession, {
      action: "expediteItem",
      step: "remake",
      itemId: recallItem.id,
      reason: "Cold plate",
    });
    expect(remake).toMatchObject({ ok: true, amountMinor: 0, createsRevenue: false, financialWrites: 0 });
    const remakeRow = (await client.query(
      "select amount_minor from restaurant_remakes where item_id = $1",
      [String(recallItem.id)],
    )).rows[0];
    expect(remakeRow.amount_minor).toBe(0);
    expect((await money(client, recallItem.id)).line_minor).toBe(1000);

    const route = await handlePhase5Service(client, manager, {
      action: "assignCatalogueStation",
      itemId: "phase5-catalogue-item",
      stationId: kitchen.id,
    });
    expect(route).toMatchObject({ ok: true, stationsInserted: 0, financialWrites: 0, stationCode: "kitchen" });
    expect((await handlePhase5Service(client, manager, {
      action: "assignCatalogueStation",
      itemId: "phase5-catalogue-item",
      stationId: grill.id,
    })).reason).toBe("station_not_recorded");
    expect((await handlePhase5Service(client, waiter, {
      action: "assignCatalogueStation",
      itemId: "phase5-catalogue-item",
      stationId: kitchen.id,
    })).reason).toBe("station_route_restricted");
    const stationsAfter = (await client.query("select count(*)::int as rows from restaurant_stations where branch_id = 'khobar'")).rows[0].rows;
    expect(stationsAfter).toBe(stationsBefore);

    await client.query(
      "insert into restaurant_bills (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open'), ($3, $2, 'khobar', 'open')",
      [`bill:${sessionId}:a`, sessionId, `bill:${sessionId}:b`],
    );
    await client.query("update restaurant_order_items set bill_id = $2 where id = $1", [recallItem.id, `bill:${sessionId}:a`]);
    const blocked = await handlePhase5Service(client, waiter, {
      action: "transferItem",
      itemId: recallItem.id,
      targetBillId: `bill:${sessionId}:b`,
      reason: "Waiter must not move money",
    });
    expect(blocked).toMatchObject({ ok: false, reason: "transfer_not_authorized", financialWrites: 0, duplicateCharge: false });
    expect((await client.query("select bill_id from restaurant_order_items where id = $1", [recallItem.id])).rows[0].bill_id).toBe(`bill:${sessionId}:a`);
    const moved = await handlePhase5Service(client, { role: "cashier", branchId: "khobar", email: "cashier.khobar@nac.test" }, {
      action: "transferItem",
      itemId: recallItem.id,
      targetBillId: `bill:${sessionId}:b`,
      reason: "Move to the other open round",
    });
    expect(moved).toMatchObject({ ok: true, financialWrites: 0, duplicateCharge: false, lineMinor: 1000 });
    const copies = (await client.query(
      "select count(*)::int as rows from restaurant_order_items where order_id = $1 and client_key = 'recall-phase5'",
      [orderId],
    )).rows[0].rows;
    expect(copies).toBe(1);
    expect((await client.query("select bill_id, line_minor from restaurant_order_items where id = $1", [recallItem.id])).rows[0]).toMatchObject({
      bill_id: `bill:${sessionId}:b`,
      line_minor: 1000,
    });
    const paymentsAfter = (await client.query("select count(*)::int as rows from restaurant_payments where branch_id = 'khobar'")).rows[0].rows;
    expect(paymentsAfter).toBe(paymentsBefore);

    await client.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    await client.query("set local session_replication_role = replica");
    await client.query(
      `insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status)
       values ($1, 'khobar', $2, $3, 'closed')`,
      [priorSessionId, priorGuestReservation, table.id],
    );
    await client.query(
      "insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'closed')",
      [priorOrderId, priorSessionId],
    );
    await client.query(
      `select id from restaurant_submit_priced_item(
        $1, 'olives-phase5', 'Olives', 1, null, null, 'prior-olives',
        1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $2)`,
      [priorOrderId, kitchen.id],
    );
    await client.query("set local session_replication_role = origin");
    const prior = await handlePhase5Service(client, manager, {
      action: "repeatPreviousVisit",
      sessionId,
      products: [{ itemId: "olives-phase5", name: "Olives", unitMinor: 1600, available: true, modifiers: [] }],
    });
    expect(prior.ok).toBe(true);
    expect(prior.sent).toBe(false);
    expect(prior.staged.every((line) => line.orderId === priorOrderId || line.itemId === "olives-phase5")).toBe(true);
    expect(prior.staged.some((line) => line.unitMinor !== 1600)).toBe(false);
  } finally {
    await client.query("rollback");
    await client.end();
  }
}, 30000);

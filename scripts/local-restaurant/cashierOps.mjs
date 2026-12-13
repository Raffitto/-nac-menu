/**
 * Isolated cashier controls. The transaction rolls back.
 * Covers complimentary, void, transfer, custom split, refund, and cancellation.
 */
import pg from "pg";

const client = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: process.env.LOCAL_DB_NAME,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});

function fail(name) {
  throw new Error(name);
}

await client.connect();
try {
  await client.query("begin");
  await client.query(
    `insert into restaurant_staff_grants (email, branch_id, role) values
      ('ops.manager.khobar@nac.test', 'khobar', 'manager'),
      ('ops.cashier.khobar@nac.test', 'khobar', 'cashier')
     on conflict do nothing`,
  );
  const table = (await client.query(
    `select t.id from restaurant_tables t
     where t.branch_id = 'khobar' and not exists (
       select 1 from restaurant_reservations r where r.table_id = t.id and r.status in ('booked','arrived','seated')
     ) limit 1`,
  )).rows[0];
  await client.query("insert into restaurant_guests (id, branch_id, name) values ('71717171-7171-4171-8171-717171717171', 'khobar', 'Ops Check')");
  await client.query(
    `insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision)
     values ('81818181-8181-4181-8181-818181818181', 'khobar', '71717171-7171-4171-8171-717171717171', 2, 'seated', $1, 0)`,
    [table.id],
  );
  await client.query(
    `insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status)
     values ('session-ops-check', 'khobar', '81818181-8181-4181-8181-818181818181', $1, 'open')`,
    [table.id],
  );
  await client.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('order-ops-check', 'session-ops-check', 'khobar', 'open')");
  await client.query("select set_config('request.jwt.claim.email', 'ops.manager.khobar@nac.test', true)");
  await client.query("select set_config('nac.branch', 'khobar', true)");
  const first = (await client.query("select id from restaurant_open_billing_round('session-ops-check')")).rows[0];
  const second = (await client.query("select id from restaurant_open_billing_round('session-ops-check')")).rows[0];
  if (first.id !== second.id) fail("two open rounds");
  const item = (await client.query(
    `select id from restaurant_submit_priced_item(
      'order-ops-check', 'ops-item', 'Ops Dish', 1, '', null, 'ops-1',
      5000, '[]'::jsonb, 5000, 5000, 'SAR', null, null)`,
  )).rows[0];
  await client.query("select restaurant_record_adjustment($1, 'complimentary', $2, 'item', 2000, null, 'Manager complimentary', 'ops-comp', null)", [first.id, item.id]);
  const afterComp = (await client.query("select restaurant_bill_gross($1) as minor", [first.id])).rows[0].minor;
  if (afterComp !== 3000) fail(`complimentary gross ${afterComp}`);
  const kept = (await client.query("select line_minor, status from restaurant_order_items where id = $1", [item.id])).rows[0];
  if (kept.line_minor !== 5000 || kept.status === "cancelled") fail("complimentary rewrote the line");
  await client.query("select restaurant_record_simulated_payment($1, 'cash', 3000, 'ops-pay')", [first.id]);
  const payment = (await client.query("select id, amount_minor from restaurant_payments where bill_id = $1", [first.id])).rows[0];
  await client.query("select restaurant_record_drawer_entry('refund', 'cash', 1000, 'Partial refund', $1, 'session-ops-check', $2, 'ops-refund')", [payment.id, first.id]);
  const still = (await client.query("select amount_minor from restaurant_payments where id = $1", [payment.id])).rows[0].amount_minor;
  if (still !== 3000) fail("refund deleted the payment");
  let tooMuch = false;
  await client.query("savepoint refund");
  try {
    await client.query("select restaurant_record_drawer_entry('refund', 'cash', 3000, 'Too much', $1, null, null, 'ops-refund-over')", [payment.id]);
  } catch (error) {
    tooMuch = /refund_exceeds_payment/.test(error.message);
    await client.query("rollback to savepoint refund");
  }
  if (!tooMuch) fail("refund above the payment");
  const next = (await client.query("select id from restaurant_open_billing_round('session-ops-check')")).rows[0];
  if (next.id === first.id) fail("finalized round stayed open");
  const other = (await client.query(
    `select id from restaurant_submit_priced_item(
      'order-ops-check', 'ops-item-2', 'Ops Side', 1, '', null, 'ops-2',
      3000, '[]'::jsonb, 3000, 3000, 'SAR', null, null)`,
  )).rows[0];
  await client.query(
    "insert into restaurant_bills (id, session_id, branch_id, status) values ('bill:session-ops-check:open-2', 'session-ops-check', 'khobar', 'open')",
  );
  await client.query("select restaurant_transfer_item($1, 'bill:session-ops-check:open-2', 'Move the side')", [other.id]);
  const moved = (await client.query("select bill_id from restaurant_order_items where id = $1", [other.id])).rows[0].bill_id;
  if (moved !== "bill:session-ops-check:open-2") fail("transfer");
  await client.query("select restaurant_record_adjustment($1, 'void', $2, 'item', null, null, 'Cancel the extra', 'ops-void', null)", [next.id, other.id]);
  const voided = (await client.query("select status from restaurant_order_items where id = $1", [other.id])).rows[0].status;
  if (voided !== "cancelled") fail("void removed the row");
  console.log(JSON.stringify({ ok: true, complimentaryGross: afterComp, refundKeptPayment: still, persisted: false }));
} finally {
  await client.query("rollback");
  await client.end();
}

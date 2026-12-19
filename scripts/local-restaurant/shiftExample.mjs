/**
 * Isolated drawer example. The transaction rolls back, so Khobar revenue is unchanged.
 * Opening 500, cash sales 2450, card 8300, guest digital 3200,
 * cash refund 150, cash removal 300. Expected cash 2500. Counted 2490. Shortage 10.
 */
import pg from "pg";

const client = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: process.env.LOCAL_DB_NAME,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});

await client.connect();
try {
  await client.query("begin");
  await client.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
  await client.query("select set_config('nac.branch', 'khobar', true)");
  const shift = (await client.query("select id from restaurant_open_shift('khobar', 50000)")).rows[0];
  const bill = (await client.query("select id from restaurant_bills where branch_id = 'khobar' limit 1")).rows[0];
  if (!bill) throw new Error("bill_not_found");
  async function pay(method, amount) {
    await client.query(
      "insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode) values ('khobar', $1, $2, $3, 'cashier.khobar@nac.test', true)",
      [bill.id, method, amount],
    );
  }
  await pay("cash", 245000);
  await pay("card", 830000);
  await pay("other", 320000);
  const payment = (await client.query(
    "select id from restaurant_payments where bill_id = $1 and method = 'cash' order by created_at desc limit 1",
    [bill.id],
  )).rows[0];
  await client.query(
    "select restaurant_record_drawer_entry('refund', 'cash', 15000, 'Simulated cash refund', $1, null, $2, 'example-refund')",
    [payment.id, bill.id],
  );
  await client.query(
    "select restaurant_record_drawer_entry('cash_out', 'cash', 30000, 'Authorized cash removal', null, null, null, 'example-cash-out')",
  );
  const closed = (await client.query(
    "select expected_cash_minor, counted_cash_minor, variance_minor, detail from restaurant_close_shift($1, 249000, 'Counted in the isolated example')",
    [shift.id],
  )).rows[0];
  if (closed.expected_cash_minor !== 250000 || closed.variance_minor !== -1000) {
    throw new Error(`drawer ${closed.expected_cash_minor} ${closed.variance_minor}`);
  }
  const detail = closed.detail;
  if (detail.card_minor !== 830000 || detail.guest_digital_minor !== 320000 || detail.cash_minor !== 245000) {
    throw new Error(`tenders ${JSON.stringify(detail)}`);
  }
  console.log(JSON.stringify({
    ok: true,
    expectedCashMinor: closed.expected_cash_minor,
    countedCashMinor: closed.counted_cash_minor,
    varianceMinor: closed.variance_minor,
    persisted: false,
  }));
} finally {
  await client.query("rollback");
  await client.end();
}

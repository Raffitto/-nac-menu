/**
 * Isolated service-intelligence proof. The transaction rolls back.
 */
import pg from "pg";
import { evaluateService } from "./serviceIntelligence.mjs";

const client = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: process.env.LOCAL_DB_NAME,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});

function fail(name, detail = "") {
  throw new Error(`${name} ${detail}`.trim());
}

await client.connect();
try {
  await client.query("begin");
  await client.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
  await client.query("select set_config('nac.branch', 'khobar', true)");
  const table = (await client.query(
    `select id from restaurant_tables t
     where branch_id = 'khobar' and not exists (
       select 1 from restaurant_reservations r where r.table_id = t.id and r.status in ('booked','arrived','seated')
     ) limit 1`,
  )).rows[0];
  await client.query("insert into restaurant_guests (id, branch_id, name) values ('73737373-7373-4373-8373-737373737373', 'khobar', 'Service Check')");
  await client.query(
    `insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision, service_date, service_time)
     values ('83838383-8383-4383-8383-838383838383', 'khobar', '73737373-7373-4373-8373-737373737373', 2, 'seated', $1, 0, current_date, '23:59')`,
    [table.id],
  );
  await client.query(
    `insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status, created_at)
     values ('session-service-check', 'khobar', '83838383-8383-4383-8383-838383838383', $1, 'open', now() - interval '20 minutes')`,
    [table.id],
  );
  const manager = { email: "manager.khobar@nac.test", branchId: "khobar", role: "manager" };
  const first = await evaluateService(client, manager);
  if (!first.ok) fail("evaluate", first.reason);
  const seated = first.alerts.find((row) => row.entity_id === "session-service-check" && row.kind === "seat_without_order" && !row.resolved_at);
  if (!seated) fail("seated without order");
  await client.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('order-service-check', 'session-service-check', 'khobar', 'open')");
  const item = (await client.query(
    `select id from restaurant_submit_priced_item(
      'order-service-check', 'service-item', 'Service Dish', 1, '', null, 'service-1',
      1000, '[]'::jsonb, 1000, 1000, 'SAR', null, null)`,
  )).rows[0];
  await client.query(
    "update restaurant_order_items set status = 'ready', status_at = now() - interval '20 minutes', station_code = 'grill', station_name = 'Grill' where id = $1",
    [item.id],
  );
  await evaluateService(client, manager);
  const levels = (await client.query(
    "select level from restaurant_service_alerts where entity_id = $1 and kind = 'ready_collect' and resolved_at is null",
    [String(item.id)],
  )).rows.map((row) => row.level);
  if (!levels.includes("supervisor") || !levels.includes("manager") || !levels.includes("watch")) fail("escalation", levels.join(","));
  await evaluateService(client, manager);
  const openReady = (await client.query(
    "select count(*)::int as count from restaurant_service_alerts where entity_id = $1 and kind = 'ready_collect' and resolved_at is null",
    [String(item.id)],
  )).rows[0].count;
  if (openReady !== 3) fail("duplicate alerts", String(openReady));
  await client.query("update restaurant_order_items set status = 'served', status_at = now() where id = $1", [item.id]);
  await evaluateService(client, manager);
  const still = (await client.query(
    "select count(*)::int as count from restaurant_service_alerts where entity_id = $1 and kind = 'ready_collect' and resolved_at is null",
    [String(item.id)],
  )).rows[0].count;
  if (still !== 0) fail("resolved", String(still));
  await client.query("select set_config('nac.branch', 'riyadh', true)");
  const other = await evaluateService(client, { email: "manager.khobar@nac.test", branchId: "riyadh", role: "manager" });
  if (other.ok) fail("riyadh used a khobar manager");
  console.log(JSON.stringify({ ok: true, levels, persisted: false }));
} finally {
  await client.query("rollback");
  await client.end();
}

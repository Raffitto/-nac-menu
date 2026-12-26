import fs from "fs";
import path from "path";
import pg from "pg";

function readLocalEnv() {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

test("a synthetic visit runs from reservation through simulated closure", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(`
      insert into restaurant_staff_grants (email, branch_id, role)
      select 'synthetic-staging-manager@nac.test', 'khobar', 'manager'
      where not exists (
        select 1 from restaurant_staff_grants
        where lower(email) = 'synthetic-staging-manager@nac.test' and branch_id = 'khobar' and role = 'manager'
      )
    `);
    await admin.query("select set_config('request.jwt.claim.email', 'synthetic-staging-manager@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), 'nac-local'), true)");
    await admin.query("insert into restaurant_tables (id, branch_id, label, verified_seats) values ('synthetic-staging-table', 'khobar', 'Staging', 4)");
    await admin.query("insert into restaurant_guests (id, branch_id, name, allergies) values ('61616161-6161-4161-8161-616161616161', 'khobar', 'Synthetic Staging', 'sesame')");
    const reservation = (await admin.query(
      "select id, revision from restaurant_create_reservation('61616161-6161-4161-8161-616161616161', 2, current_date, '19:00')",
    )).rows[0];
    await admin.query("select restaurant_assign_table($1, 'synthetic-staging-table', $2)", [reservation.id, reservation.revision]);
    const seatedRevision = (await admin.query("select revision from restaurant_reservations where id = $1", [reservation.id])).rows[0].revision;
    const seated = (await admin.query("select status from restaurant_mark_seated($1, $2)", [reservation.id, seatedRevision])).rows[0];
    expect(seated.status).toBe("seated");
    const openRevision = (await admin.query("select revision from restaurant_reservations where id = $1", [reservation.id])).rows[0].revision;
    await admin.query("select restaurant_open_session('synthetic-staging-session', $1, $2)", [reservation.id, openRevision]);
    await admin.query("select restaurant_add_order('synthetic-staging-order', 'synthetic-staging-session')");
    const item = (await admin.query(`
      insert into restaurant_order_items (
        order_id, branch_id, item_name, quantity, status,
        base_unit_minor, unit_minor, line_minor, currency, priced_at
      ) values (
        'synthetic-staging-order', 'khobar', 'Olives', 1, 'queued',
        1600, 1600, 1600, 'SAR', now()
      ) returning id, allergy_alert
    `)).rows[0];
    expect(item.allergy_alert).toBe("sesame");
    const station = (await admin.query(
      "select id from restaurant_stations where branch_id = 'khobar' and active is not false order by code limit 1",
    )).rows[0];
    expect(station?.id).toBeTruthy();
    await admin.query("select restaurant_route_unassigned_item($1, $2)", [item.id, station.id]);
    await admin.query("select restaurant_set_item_status($1, 'preparing')", [item.id]);
    await admin.query("select restaurant_set_item_status($1, 'served')", [item.id]);
    await admin.query("savepoint shift");
    try {
      await admin.query("select restaurant_open_shift('khobar', 0)");
    } catch (error) {
      if (!String(error.message).includes("shift_already_open")) throw error;
      await admin.query("rollback to savepoint shift");
    }
    await admin.query("select restaurant_open_bill('synthetic-staging-bill', 'synthetic-staging-session')");
    const payment = (await admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-staging-bill', 'card', 1600, 'synthetic-staging-pay')",
    )).rows[0];
    await admin.query("savepoint cash");
    await expect(admin.query(
      "select restaurant_record_drawer_entry('refund', 'cash', 100, 'synthetic', $1, 'synthetic-staging-session', 'synthetic-staging-bill', 'synthetic-staging-cash')",
      [payment.id],
    )).rejects.toThrow(/tender_mismatch/);
    await admin.query("rollback to savepoint cash");
    await admin.query(
      "select restaurant_record_drawer_entry('refund', 'card', 100, 'synthetic', $1, 'synthetic-staging-session', 'synthetic-staging-bill', 'synthetic-staging-card')",
      [payment.id],
    );
    await admin.query("select restaurant_finalize_simulated_bill('synthetic-staging-bill')");
    await admin.query("select restaurant_close_paid('synthetic-staging-session')");
    await admin.query("savepoint closed");
    await expect(admin.query(`
      insert into restaurant_order_items (
        order_id, branch_id, item_name, quantity, status,
        base_unit_minor, unit_minor, line_minor, currency, priced_at
      ) values (
        'synthetic-staging-order', 'khobar', 'Water', 1, 'queued',
        600, 600, 600, 'SAR', now()
      )
    `)).rejects.toThrow(/session_not_open/);
    await admin.query("rollback to savepoint closed");
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

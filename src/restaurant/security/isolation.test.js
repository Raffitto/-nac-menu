import fs from "fs";
import path from "path";
import pg from "pg";

function readLocalEnv() {
  const file = path.resolve(__dirname, "../../../scripts/local-restaurant/.env");
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(file, "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

test("the api role cannot cross a branch or update a bill directly", async () => {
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
  const api = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "nac_restaurant_api",
    password: env.LOCAL_API_ROLE_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  await api.connect();
  try {
    await admin.query(
      `insert into restaurant_staff_grants (email, branch_id, role)
       values ('waiter.khobar@nac.test', 'khobar', 'waiter')
       on conflict (email, branch_id, role) do update set revoked_at = null`,
    );
    const role = (await admin.query(
      "select rolsuper, rolbypassrls from pg_roles where rolname = 'nac_restaurant_api'",
    )).rows[0];
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });

    await api.query("begin");
    const directory = (await api.query("select count(*)::int as n from restaurant_staff_grants")).rows[0];
    expect(directory.n).toBe(0);
    const sessions = (await api.query("select count(*)::int as n from restaurant_dev_sessions")).rows[0];
    expect(sessions.n).toBe(0);
    await api.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    const own = (await api.query(
      "select count(*)::int as n from restaurant_staff_grants where lower(email) = 'waiter.khobar@nac.test'",
    )).rows[0];
    const others = (await api.query(
      "select count(*)::int as n from restaurant_staff_grants where lower(email) <> 'waiter.khobar@nac.test'",
    )).rows[0];
    expect(own.n).toBeGreaterThan(0);
    expect(others.n).toBe(0);

    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('fixture-isolation-table', 'khobar', 'Isolation')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('fixture-isolation-session', 'khobar', 'fixture-isolation-table', 'open')");
    await admin.query("insert into restaurant_bills (id, session_id, branch_id, status) values ('fixture-isolation-bill', 'fixture-isolation-session', 'khobar', 'open')");
    const bill = (await api.query(
      "select id from restaurant_bills where branch_id = 'khobar' limit 1",
    )).rows[0];
    expect(bill?.id).toBeTruthy();
    await api.query("select set_config('nac.branch', 'riyadh', true)");
    const crossed = (await api.query("select count(*)::int as n from restaurant_bills where id = $1", [bill.id])).rows[0];
    expect(crossed.n).toBe(0);
    await api.query("select set_config('nac.branch', 'other-customer', true)");
    const otherTenant = (await api.query(
      "select count(*)::int as n from restaurant_bills where id = $1",
      [bill.id],
    )).rows[0];
    expect(otherTenant.n).toBe(0);
    await api.query("rollback");

    await expect(api.query("update restaurant_bills set gross_minor = gross_minor where false")).rejects.toMatchObject({
      code: "42501",
    });
    await api.query("rollback");

    await api.query("begin");
    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await api.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    await expect(api.query(
      "select public.restaurant_record_drawer_entry('refund', 'cash', 100, 'fortress negative', null, null, null)",
    )).rejects.toThrow(/branch_forbidden|role_forbidden/);
    await api.query("rollback");
  } finally {
    await api.query("rollback").catch(() => {});
    await api.end();
    await admin.query("delete from restaurant_bills where id = 'fixture-isolation-bill'").catch(() => {});
    await admin.query("delete from restaurant_sessions where id = 'fixture-isolation-session'").catch(() => {});
    await admin.query("delete from restaurant_tables where id = 'fixture-isolation-table'").catch(() => {});
    await admin.end();
  }
});

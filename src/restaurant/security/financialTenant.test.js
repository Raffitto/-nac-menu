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

test("tagged bills on one branch stay inside their tenant", async () => {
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
  const before = (await admin.query("select count(*)::int as n from restaurant_bills")).rows[0].n;
  try {
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-62-table', 'synthetic-62', '62')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-62-session', 'synthetic-62', 'synthetic-62-table', 'open')");
    await admin.query(`insert into restaurant_bills (id, branch_id, session_id, status, tenant_id) values
      ('synthetic-62-alpha', 'synthetic-62', 'synthetic-62-session', 'open', 'tenant-alpha'),
      ('synthetic-62-beta', 'synthetic-62', 'synthetic-62-session', 'open', 'tenant-beta')`);
    await admin.query("commit");
    await api.query("begin");
    await api.query("select set_config('nac.branch', 'synthetic-62', true)");
    await api.query("select set_config('nac.tenant', 'tenant-alpha', true)");
    const visible = (await api.query(
      "select id from restaurant_bills where id like 'synthetic-62-%' order by id",
    )).rows.map((row) => row.id);
    expect(visible).toEqual(["synthetic-62-alpha"]);
    await api.query("rollback");
    await expect(admin.query(
      "insert into restaurant_bills (id, branch_id, session_id, status, tenant_id) values ('synthetic-62-wrong', 'khobar', 'synthetic-62-session', 'open', 'tenant-beta')",
    )).rejects.toThrow(/tenant_forbidden/);
  } finally {
    await api.query("rollback").catch(() => {});
    await admin.query("delete from restaurant_bills where id like 'synthetic-62-%'");
    await admin.query("delete from restaurant_sessions where id = 'synthetic-62-session'");
    await admin.query("delete from restaurant_tables where id = 'synthetic-62-table'");
    const after = (await admin.query("select count(*)::int as n from restaurant_bills")).rows[0].n;
    expect(after).toBe(before);
    await api.end();
    await admin.end();
  }
});

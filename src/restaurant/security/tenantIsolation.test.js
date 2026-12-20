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

test("the same branch name under another tenant is invisible", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const api = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "nac_restaurant_api",
    password: env.LOCAL_API_ROLE_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await api.connect();
  const employeeA = "synthetic-tenant-alpha";
  const employeeB = "synthetic-tenant-beta";
  try {
    await api.query("begin");
    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'tenant-alpha', true)");
    await api.query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, tenant_id)
       values ($1, 'khobar', 'waiter', 'abc', 'abc', 'tenant-alpha')`,
      [employeeA],
    );
    await api.query("select set_config('nac.tenant', 'tenant-beta', true)");
    await api.query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, tenant_id)
       values ($1, 'khobar', 'waiter', 'def', 'def', 'tenant-beta')`,
      [employeeB],
    );
    await api.query("select set_config('nac.tenant', 'tenant-alpha', true)");
    const visible = (await api.query(
      "select employee_id from restaurant_service_pins where employee_id in ($1, $2) order by employee_id",
      [employeeA, employeeB],
    )).rows.map((row) => row.employee_id);
    expect(visible).toEqual([employeeA]);
    await api.query("rollback");
  } finally {
    await api.query("rollback").catch(() => {});
    await api.end();
  }
});

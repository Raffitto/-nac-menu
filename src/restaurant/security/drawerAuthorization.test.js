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

async function attempt(admin, email, branch, tenant) {
  await admin.query("begin");
  await admin.query("select set_config('request.jwt.claim.email', $1, true)", [email]);
  if (branch) await admin.query("select set_config('nac.branch', $1, true)", [branch]);
  if (tenant) await admin.query("select set_config('nac.tenant', $1, true)", [tenant]);
  try {
    await admin.query(
      "select restaurant_record_drawer_entry('cash_in', 'cash', 100, 'synthetic-71', null, null, null, 'synthetic-71-key')",
    );
    await admin.query("rollback");
    return "ok";
  } catch (error) {
    await admin.query("rollback");
    return error.message;
  }
}

test("drawer entry uses the session branch and rejects other roles", async () => {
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
  const email = "synthetic-71@nac.test";
  try {
    await admin.query(
      "insert into restaurant_staff_grants (email, branch_id, role) values ($1, 'khobar', 'cashier'), ($1, 'riyadh', 'waiter')",
      [email],
    );
    expect(await attempt(admin, email, null, "nac-local")).toMatch(/branch_required/);
    expect(await attempt(admin, email, "riyadh", "nac-local")).toMatch(/role_forbidden/);
    expect(await attempt(admin, email, "khobar", "tenant-beta")).toMatch(/tenant_forbidden/);
    expect(await attempt(admin, email, "khobar", "nac-local")).toBe("ok");

    await admin.query("update restaurant_staff_grants set role = 'cleaner' where email = $1 and branch_id = 'khobar'", [email]);
    expect(await attempt(admin, email, "khobar", "nac-local")).toMatch(/role_forbidden/);

    for (const role of ["host", "waiter", "kitchen"]) {
      await admin.query("update restaurant_staff_grants set role = $2 where email = $1 and branch_id = 'khobar'", [email, role]);
      expect(await attempt(admin, email, "khobar", "nac-local")).toMatch(/role_forbidden/);
    }
    for (const role of ["cashier", "manager", "administrator"]) {
      await admin.query("update restaurant_staff_grants set role = $2 where email = $1 and branch_id = 'khobar'", [email, role]);
      expect(await attempt(admin, email, "khobar", "nac-local")).toBe("ok");
    }
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.query("delete from restaurant_incidents where reason = 'synthetic-71'");
    await admin.query("delete from restaurant_drawer_entries where reason = 'synthetic-71'");
    await admin.query("delete from restaurant_staff_grants where email = $1", [email]);
    await admin.end();
  }
});

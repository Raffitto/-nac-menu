import fs from "fs";
import path from "path";
import pg from "pg";

function readLocalEnv() {
  const env = {};
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

test("mapped financial rows share one tenant and an unmapped row aborts", async () => {
  const env = readLocalEnv();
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
    const counts = await admin.query(`
      select
        (select count(*)::int from restaurant_bills where tenant_id is null) bills,
        (select count(*)::int from restaurant_payments where tenant_id is null) payments,
        (select count(*)::int from restaurant_payments p
           join restaurant_bills b on b.id = p.bill_id
           where p.tenant_id is distinct from b.tenant_id) mismatched
    `);
    expect(counts.rows[0]).toEqual({ bills: 0, payments: 0, mismatched: 0 });
    const again = await admin.query("select coalesce(sum(updated), 0)::int as n from restaurant_backfill_financial_tenants()");
    expect(again.rows[0].n).toBeGreaterThan(0);
    const logged = await admin.query("select count(*)::int as n from restaurant_tenant_backfill_log where rolled_back_at is null");
    const second = await admin.query("select count(*)::int as n from restaurant_tenant_backfill_log where rolled_back_at is null");
    expect(second.rows[0].n).toBe(logged.rows[0].n);

    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-65-table', 'synthetic-65', '65')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-65-session', 'synthetic-65', 'synthetic-65-table', 'open')");
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-65-bill', 'synthetic-65', 'synthetic-65-session', 'open')");
    await expect(admin.query("select restaurant_backfill_financial_tenants()")).rejects.toThrow(/tenant_bill_ambiguous/);
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

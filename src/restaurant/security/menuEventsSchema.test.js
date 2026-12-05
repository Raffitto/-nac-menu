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

test("phase629 creates menu_events for the guest insert and dashboard select", async () => {
  const sql = fs.readFileSync(path.resolve("scripts/local-restaurant/phase629-menu-events.sql"), "utf8");
  expect(sql).toContain("create table if not exists public.menu_events");
  expect(sql).toContain("event_type text not null");
  expect(sql).toContain("selected_allergens jsonb");
  expect(sql).toContain("employee_role text");
  expect(sql).toContain("enable row level security");
  expect(sql).not.toMatch(/insert into public\.menu_events/i);

  const env = readLocalEnv();
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 3000,
  });
  await admin.connect();
  try {
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) await admin.query(`create role ${roleName} nologin`);
    }
    await admin.query("begin");
    await admin.query("drop table if exists public.menu_events");
    await admin.query(sql);
    const columns = await admin.query(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'menu_events'
    `);
    const names = columns.rows.map((row) => row.column_name);
    for (const column of ["event_type", "branch_id", "session_id", "item_name_en", "selected_allergens", "metadata", "employee_role"]) {
      expect(names).toContain(column);
    }
    const rls = await admin.query("select relrowsecurity from pg_class where relname = 'menu_events'");
    expect(rls.rows[0].relrowsecurity).toBe(true);
    const privileges = await admin.query(`
      select
        has_table_privilege('anon', 'public.menu_events', 'insert') as anon_insert,
        has_table_privilege('anon', 'public.menu_events', 'select') as anon_select,
        has_table_privilege('authenticated', 'public.menu_events', 'select') as auth_select,
        has_table_privilege('authenticated', 'public.menu_events', 'insert') as auth_insert
    `);
    expect(privileges.rows[0]).toEqual({
      anon_insert: true,
      anon_select: false,
      auth_select: true,
      auth_insert: false,
    });
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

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

test("migration order cannot leave the restaurant API role on unrelated objects", async () => {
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
    await admin.query("create table if not exists public.synthetic_m175_secret (id integer primary key)");
    await admin.query(`
      create or replace function public.synthetic_m175_secret()
      returns integer language sql security definer set search_path to public as $fn$ select 1 $fn$
    `);
    await admin.query("revoke all on function public.synthetic_m175_secret() from public");
    await admin.query("do $r$ begin if not exists (select 1 from pg_roles where rolname = 'synthetic_management') then create role synthetic_management nologin; end if; end $r$");
    await admin.query("grant select on public.synthetic_m175_secret to synthetic_management");
    await admin.query("grant execute on function public.synthetic_m175_secret() to synthetic_management");
    await admin.query("grant select on all tables in schema public to nac_restaurant_api");
    await admin.query("grant execute on all functions in schema public to nac_restaurant_api");
    const before = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_secret', 'select') as api_table,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as api_fn
    `);
    expect(before.rows[0].api_table).toBe(true);
    expect(before.rows[0].api_fn).toBe(true);
    const sql = fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8");
    await admin.query(sql);
    const after = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_secret', 'select') as api_table,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as api_fn,
        has_table_privilege('synthetic_management', 'public.synthetic_m175_secret', 'select') as management_table,
        has_function_privilege('synthetic_management', 'public.synthetic_m175_secret()', 'execute') as management_fn,
        has_table_privilege('nac_restaurant_api', 'public.menu_staff_scope', 'select') as menu_table,
        has_function_privilege('nac_restaurant_api', 'public.nac_menu_staff_branch()', 'execute') as menu_fn,
        has_function_privilege('synthetic_management', 'public.nac_menu_staff_branch()', 'execute') as management_menu,
        has_function_privilege('nac_restaurant_api', 'public.nac_auth_email()', 'execute') as auth_email,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_sessions', 'select') as sessions,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_business_date(text)', 'execute') as business_date
    `);
    expect(after.rows[0]).toMatchObject({
      api_table: false,
      api_fn: false,
      management_table: true,
      management_fn: true,
      menu_table: false,
      menu_fn: false,
      management_menu: true,
      auth_email: true,
      sessions: true,
      business_date: true,
    });
    const anon = await admin.query("select 1 from pg_roles where rolname = 'anon'");
    if (anon.rowCount) {
      const anonExec = await admin.query("select has_function_privilege('anon', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as ok");
      expect(anonExec.rows[0].ok).toBe(false);
    }
    const authenticated = await admin.query("select 1 from pg_roles where rolname = 'authenticated'");
    if (authenticated.rowCount) {
      const authExec = await admin.query("select has_function_privilege('authenticated', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as ok");
      expect(authExec.rows[0].ok).toBe(false);
    }
    await admin.query("create table if not exists public.synthetic_m175_future (id integer primary key)");
    await admin.query("revoke all on function public.synthetic_m175_secret() from public");
    const future = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_future', 'select') as table_ok,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as fn_ok
    `);
    expect(future.rows[0].table_ok).toBe(false);
    expect(future.rows[0].fn_ok).toBe(false);
  } finally {
    await admin.query("drop table if exists public.synthetic_m175_secret");
    await admin.query("drop table if exists public.synthetic_m175_future");
    await admin.query("drop function if exists public.synthetic_m175_secret()");
    await admin.query("revoke all privileges on all functions in schema public from synthetic_management");
    await admin.query("drop role if exists synthetic_management");
    await admin.end();
  }
});

test("allowlist preserves SELECT-only and RPC grants for phase622 and phase624 when run last", async () => {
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
    await admin.query("begin");
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase622-khobar-bar.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase624-affogato-handoff.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8"));
    const check = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'select') as prep_sel,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'insert') as prep_ins,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'update') as prep_upd,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'delete') as prep_del,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'select') as handoff_sel,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'insert') as handoff_ins,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'update') as handoff_upd,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'delete') as handoff_del,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_advance_preparation(uuid,text)', 'execute') as adv_exec,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_confirm_affogato_handoff(uuid,text)', 'execute') as handoff_exec,
        has_function_privilege('public', 'public.restaurant_set_station_status(text,text,text)', 'execute') as pub_station,
        has_function_privilege('public', 'public.restaurant_set_item_status(uuid,text)', 'execute') as pub_item,
        has_function_privilege('public', 'public.restaurant_set_order_status(text,text)', 'execute') as pub_order,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_station_status(text,text,text)', 'execute') as api_station,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_item_status(uuid,text)', 'execute') as api_item,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_order_status(text,text)', 'execute') as api_order
    `);
    expect(check.rows[0]).toEqual({
      prep_sel: true,
      prep_ins: false,
      prep_upd: false,
      prep_del: false,
      handoff_sel: true,
      handoff_ins: false,
      handoff_upd: false,
      handoff_del: false,
      adv_exec: true,
      handoff_exec: true,
      pub_station: false,
      pub_item: false,
      pub_order: false,
      api_station: true,
      api_item: true,
      api_order: true,
    });
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (exists.rowCount) {
        const denied = await admin.query(
          `select
             has_function_privilege($1, 'public.restaurant_set_station_status(text,text,text)', 'execute') as s,
             has_function_privilege($1, 'public.restaurant_set_item_status(uuid,text)', 'execute') as i,
             has_function_privilege($1, 'public.restaurant_set_order_status(text,text)', 'execute') as o`,
          [roleName],
        );
        expect(denied.rows[0]).toEqual({ s: false, i: false, o: false });
      }
    }
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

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

const BOUNDARY_ROLES = ["anon", "authenticated", "phase627_mgmt"];

test("phase627 revokes blanket security-definer execute and keeps the restaurant API allowlist", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 3000,
  });
  await admin.connect();
  const created = [];
  try {
    for (const roleName of BOUNDARY_ROLES) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) {
        await admin.query(`create role ${roleName} nologin`);
        created.push(roleName);
      }
    }
    await admin.query("begin");
    await admin.query(`
      create function public.phase627_probe()
      returns integer language sql security definer set search_path to public as $fn$ select 1 $fn$
    `);
    await admin.query("grant execute on function public.phase627_probe() to public");
    for (const roleName of BOUNDARY_ROLES) {
      await admin.query(`grant execute on function public.phase627_probe() to ${roleName}`);
    }
    await admin.query("grant execute on function public.phase627_probe() to nac_restaurant_api");
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8"));
    const widened = await admin.query(`
      select
        has_function_privilege('anon', 'public.phase627_probe()', 'execute') as anon_probe,
        has_function_privilege('nac_restaurant_api', 'public.phase627_probe()', 'execute') as api_probe,
        has_function_privilege('authenticated', 'public.nac_menu_staff_branch()', 'execute') as auth_menu,
        has_function_privilege('phase627_mgmt', 'public.nac_menu_can_edit_branch(text)', 'execute') as mgmt_menu
    `);
    expect(widened.rows[0]).toEqual({
      anon_probe: true,
      api_probe: false,
      auth_menu: true,
      mgmt_menu: true,
    });

    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase627-definer-execute.sql"), "utf8"));
    const after = await admin.query(`
      select
        has_function_privilege('public', 'public.phase627_probe()', 'execute') as pub_probe,
        has_function_privilege('anon', 'public.phase627_probe()', 'execute') as anon_probe,
        has_function_privilege('authenticated', 'public.phase627_probe()', 'execute') as auth_probe,
        has_function_privilege('phase627_mgmt', 'public.phase627_probe()', 'execute') as mgmt_probe,
        has_function_privilege('nac_restaurant_api', 'public.phase627_probe()', 'execute') as api_probe,
        has_function_privilege('public', 'public.nac_menu_staff_branch()', 'execute') as pub_menu,
        has_function_privilege('anon', 'public.nac_menu_staff_branch()', 'execute') as anon_menu,
        has_function_privilege('authenticated', 'public.nac_menu_staff_all_branches()', 'execute') as auth_all,
        has_function_privilege('phase627_mgmt', 'public.nac_menu_can_edit_branch(text)', 'execute') as mgmt_menu,
        has_function_privilege('nac_restaurant_api', 'public.nac_menu_staff_branch()', 'execute') as api_menu,
        has_function_privilege('anon', 'public.restaurant_set_item_status(uuid,text)', 'execute') as anon_item,
        has_function_privilege('authenticated', 'public.restaurant_set_order_status(text,text)', 'execute') as auth_order,
        has_function_privilege('authenticated', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as auth_pay,
        has_function_privilege('public', 'public.restaurant_recall_order_item(uuid)', 'execute') as pub_recall,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_item_status(uuid,text)', 'execute') as api_item,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_station_status(text,text,text)', 'execute') as api_station,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_order_status(text,text)', 'execute') as api_order,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_advance_preparation(uuid,text)', 'execute') as api_advance,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_recall_order_item(uuid)', 'execute') as api_recall,
        has_function_privilege('nac_restaurant_api', 'public.nac_auth_email()', 'execute') as api_email,
        has_function_privilege('nac_restaurant_api', 'public.nac_normalize_branch_id(text)', 'execute') as api_branch,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'status', 'update') as status_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'collected_at', 'update') as collected_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'delivered_at', 'update') as delivered_upd
    `);
    expect(after.rows[0]).toEqual({
      pub_probe: false,
      anon_probe: false,
      auth_probe: false,
      mgmt_probe: false,
      api_probe: false,
      pub_menu: false,
      anon_menu: false,
      auth_all: false,
      mgmt_menu: false,
      api_menu: false,
      anon_item: false,
      auth_order: false,
      auth_pay: false,
      pub_recall: false,
      api_item: true,
      api_station: true,
      api_order: true,
      api_advance: true,
      api_recall: true,
      api_email: true,
      api_branch: true,
      status_upd: false,
      collected_upd: false,
      delivered_upd: false,
    });
    const orderFn = (await admin.query(
      "select pg_get_functiondef('public.restaurant_set_order_status(text,text)'::regprocedure) as def",
    )).rows[0].def;
    expect(orderFn).toContain("nac_normalize_branch_id");
    expect(orderFn).toContain("transition_not_allowed");
    expect(orderFn).toContain("administrator");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.query("drop function if exists public.phase627_probe()").catch(() => {});
    for (const roleName of created.reverse()) {
      await admin.query(`drop role if exists ${roleName}`);
    }
    await admin.end();
  }
});

test("phase628 restores shared authenticated execute and keeps restaurant operations closed", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 3000,
  });
  await admin.connect();
  const created = [];
  try {
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) {
        await admin.query(`create role ${roleName} nologin`);
        created.push(roleName);
      }
    }
    await admin.query("begin");
    await admin.query(`
      create function public.ask_nac_vault_role()
      returns text language sql security definer set search_path to public as $fn$ select 'none' $fn$
    `);
    await admin.query(`
      create function public.phase628_not_shared()
      returns integer language sql security definer set search_path to public as $fn$ select 1 $fn$
    `);
    await admin.query(`
      create function public.ask_nac_vault_storage_upload_debug(p_email text, p_object_name text)
      returns jsonb language sql security definer set search_path to public as $fn$ select '{}'::jsonb $fn$
    `);
    await admin.query("grant execute on function public.ask_nac_vault_role() to anon, authenticated");
    await admin.query("grant execute on function public.phase628_not_shared() to anon, authenticated");
    await admin.query("grant execute on function public.ask_nac_vault_storage_upload_debug(text, text) to anon, authenticated");
    await admin.query("grant execute on function public.nac_menu_staff_branch() to anon, authenticated");
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase627-definer-execute.sql"), "utf8"));
    const stripped = await admin.query(`
      select
        has_function_privilege('authenticated', 'public.nac_menu_staff_branch()', 'execute') as auth_menu,
        has_function_privilege('authenticated', 'public.ask_nac_vault_role()', 'execute') as auth_vault
    `);
    expect(stripped.rows[0]).toEqual({ auth_menu: false, auth_vault: false });
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase628-shared-execute.sql"), "utf8"));
    const restored = await admin.query(`
      select
        has_function_privilege('authenticated', 'public.nac_menu_staff_branch()', 'execute') as auth_menu,
        has_function_privilege('authenticated', 'public.nac_menu_can_edit_branch(text)', 'execute') as auth_edit,
        has_function_privilege('authenticated', 'public.ask_nac_vault_role()', 'execute') as auth_vault,
        has_function_privilege('anon', 'public.nac_menu_staff_branch()', 'execute') as anon_menu,
        has_function_privilege('anon', 'public.ask_nac_vault_role()', 'execute') as anon_vault,
        has_function_privilege('authenticated', 'public.phase628_not_shared()', 'execute') as auth_probe,
        has_function_privilege('anon', 'public.phase628_not_shared()', 'execute') as anon_probe,
        has_function_privilege('authenticated', 'public.ask_nac_vault_storage_upload_debug(text, text)', 'execute') as auth_debug,
        has_function_privilege('anon', 'public.ask_nac_vault_storage_upload_debug(text, text)', 'execute') as anon_debug,
        has_function_privilege('authenticated', 'public.restaurant_set_item_status(uuid,text)', 'execute') as auth_item,
        has_function_privilege('anon', 'public.restaurant_set_order_status(text,text)', 'execute') as anon_order,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_item_status(uuid,text)', 'execute') as api_item,
        has_function_privilege('nac_restaurant_api', 'public.nac_menu_staff_branch()', 'execute') as api_menu
    `);
    expect(restored.rows[0]).toEqual({
      auth_menu: true,
      auth_edit: true,
      auth_vault: true,
      anon_menu: false,
      anon_vault: false,
      auth_probe: false,
      anon_probe: false,
      auth_debug: false,
      anon_debug: false,
      auth_item: false,
      anon_order: false,
      api_item: true,
      api_menu: false,
    });
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.query("drop function if exists public.ask_nac_vault_role()").catch(() => {});
    await admin.query("drop function if exists public.phase628_not_shared()").catch(() => {});
    await admin.query("drop function if exists public.ask_nac_vault_storage_upload_debug(text, text)").catch(() => {});
    for (const roleName of created.reverse()) {
      await admin.query(`drop role if exists ${roleName}`);
    }
    await admin.end();
  }
});

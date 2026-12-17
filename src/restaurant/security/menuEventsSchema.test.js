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

test("phase629 creates menu_events for the guest insert and dashboard select", async () => {
  const sql = fs.readFileSync(path.resolve("scripts/local-restaurant/phase629-menu-events.sql"), "utf8");
  expect(sql).toContain("create table if not exists public.menu_events");
  expect(sql).toContain("event_type text not null");
  expect(sql).toContain("selected_allergens jsonb");
  expect(sql).toContain("employee_role text");
  expect(sql).toContain("enable row level security");
  expect(sql).not.toMatch(/insert into public\.menu_events/i);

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
  try {
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) await admin.query(`create role ${roleName} nologin`);
    }
    await admin.query("begin");
    await admin.query("drop table if exists public.menu_events cascade");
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

test("phase630 keeps guest analytics on Khobar and hides the other branch", async () => {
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
  const phase629 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase629-menu-events.sql"), "utf8");
  const phase630 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase630-menu-events-branch.sql"), "utf8");
  try {
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) await admin.query(`create role ${roleName} nologin`);
    }
    await admin.query("begin");
    await admin.query(`
      create table if not exists public.menu_staff_scope (
        email text primary key,
        branch_id text,
        role text,
        updated_at timestamptz not null default now()
      )
    `);
    await admin.query(`
      create or replace function public.nac_auth_email()
      returns text language sql stable security definer set search_path to public
      as $fn$ select lower(trim(coalesce(nullif(current_setting('request.jwt.claim.email', true), ''), ''))) $fn$
    `);
    await admin.query(`
      create or replace function public.nac_normalize_branch_id(p text)
      returns text language sql immutable as $fn$
        select case
          when lower(trim(coalesce(p, ''))) in ('khobar', 'riyadh', 'jeddah') then lower(trim(p))
          else null
        end
      $fn$
    `);
    await admin.query(`
      create or replace function public.nac_menu_staff_all_branches()
      returns boolean language sql stable security definer set search_path to public
      as $fn$
        select exists (
          select 1 from public.menu_staff_scope s
          where lower(s.email) = public.nac_auth_email()
            and s.branch_id is null
            and s.role in ('developer', 'ceo')
        )
      $fn$
    `);
    await admin.query(`
      create or replace function public.nac_menu_staff_branch()
      returns text language sql stable security definer set search_path to public
      as $fn$
        select s.branch_id from public.menu_staff_scope s
        where lower(s.email) = public.nac_auth_email()
        limit 1
      $fn$
    `);
    await admin.query(`
      create or replace function public.nac_menu_can_edit_branch(p_branch text)
      returns boolean language sql stable security definer set search_path to public
      as $fn$
        select case
          when coalesce(public.nac_auth_email(), '') = '' then false
          when public.nac_menu_staff_all_branches() then true
          when public.nac_normalize_branch_id(p_branch) = public.nac_menu_staff_branch() then true
          else false
        end
      $fn$
    `);
    await admin.query("drop table if exists public.menu_events cascade");
    await admin.query(phase629);
    await admin.query(phase630);
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager')
      on conflict (email) do update set branch_id = excluded.branch_id, role = excluded.role
    `);
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, item_name_en)
      values ('item_open', 'khobar', 'Olives'), ('item_open', 'jeddah', 'Kabsa')
    `);

    await admin.query("set local role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', true)");
    const khobarJeddah = await admin.query("select count(*)::int as n from public.menu_events where branch_id = 'jeddah'");
    const khobarOwn = await admin.query("select item_name_en from public.menu_events where branch_id = 'khobar'");
    expect(khobarJeddah.rows[0].n).toBe(0);
    expect(khobarOwn.rows.map((row) => row.item_name_en)).toEqual(["Olives"]);

    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.staff@nac.test', true)");
    const jeddahKhobar = await admin.query("select count(*)::int as n from public.menu_events where branch_id = 'khobar'");
    const jeddahOwn = await admin.query("select item_name_en from public.menu_events where branch_id = 'jeddah'");
    expect(jeddahKhobar.rows[0].n).toBe(0);
    expect(jeddahOwn.rows.map((row) => row.item_name_en)).toEqual(["Kabsa"]);
    await admin.query("reset role");

    await admin.query("set local role anon");
    await admin.query("savepoint anon_read");
    await expect(admin.query("select count(*) from public.menu_events")).rejects.toThrow(/permission denied/);
    await admin.query("rollback to savepoint anon_read");
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id, metadata, employee_role, item_name_en)
      values ('category_open', 'jeddah', 'sess-secret', '{"user_agent":"spy"}'::jsonb, 'manager', 'Dinner')
    `);
    await admin.query("reset role");
    const stored = await admin.query(`
      select branch_id, session_id, metadata, employee_role, event_type, item_name_en
      from public.menu_events where event_type = 'category_open'
    `);
    expect(stored.rows).toEqual([{
      branch_id: "khobar",
      session_id: null,
      metadata: null,
      employee_role: null,
      event_type: "category_open",
      item_name_en: "Dinner",
    }]);
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

async function withMenuIdentity(admin, sql) {
  for (const roleName of ["anon", "authenticated"]) {
    const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
    if (!exists.rowCount) await admin.query(`create role ${roleName} nologin`);
  }
  await admin.query(`
    create table if not exists public.menu_staff_scope (
      email text primary key, branch_id text, role text, updated_at timestamptz not null default now()
    )
  `);
  await admin.query(`
    create or replace function public.nac_auth_email()
    returns text language sql stable security definer set search_path to public
    as $fn$ select lower(trim(coalesce(nullif(current_setting('request.jwt.claim.email', true), ''), ''))) $fn$
  `);
  await admin.query(`
    create or replace function public.nac_normalize_branch_id(p text)
    returns text language sql immutable as $fn$
      select case when lower(trim(coalesce(p, ''))) in ('khobar', 'riyadh', 'jeddah') then lower(trim(p)) else null end
    $fn$
  `);
  await admin.query(`
    create or replace function public.nac_menu_staff_all_branches()
    returns boolean language sql stable security definer set search_path to public
    as $fn$
      select exists (
        select 1 from public.menu_staff_scope s
        where lower(s.email) = public.nac_auth_email() and s.branch_id is null and s.role in ('developer', 'ceo')
      )
    $fn$
  `);
  await admin.query(`
    create or replace function public.nac_menu_staff_branch()
    returns text language sql stable security definer set search_path to public
    as $fn$
      select s.branch_id from public.menu_staff_scope s where lower(s.email) = public.nac_auth_email() limit 1
    $fn$
  `);
  await admin.query(`
    create or replace function public.nac_menu_can_edit_branch(p_branch text)
    returns boolean language sql stable security definer set search_path to public
    as $fn$
      select case
        when coalesce(public.nac_auth_email(), '') = '' then false
        when public.nac_menu_staff_all_branches() then true
        when public.nac_normalize_branch_id(p_branch) = public.nac_menu_staff_branch() then true
        else false
      end
    $fn$
  `);
  await admin.query(sql);
}

test("phase631 rejects cross-branch analytics and counts hashed guest sessions", async () => {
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
  const phase629 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase629-menu-events.sql"), "utf8");
  const phase630 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase630-menu-events-branch.sql"), "utf8");
  const phase631 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase631-menu-analytics-scope.sql"), "utf8");
  try {
    await admin.query("begin");
    await withMenuIdentity(admin, "select 1");
    await admin.query("drop table if exists public.menu_events cascade");
    await admin.query("drop function if exists public.get_bi_dashboard(text, int)");
    await admin.query("drop function if exists public.get_bi_dashboard_unscoped(text, int)");
    await admin.query(phase629);
    await admin.query(phase630);
    await admin.query(`
      create function public.get_bi_dashboard(p_branch text, p_hours int)
      returns jsonb language sql security definer set search_path to public as $fn$
        select jsonb_build_object(
          'branch', p_branch,
          'events', (select count(*)::int from public.menu_events e where p_branch is null or e.branch_id = p_branch),
          'sessions', (select count(distinct e.session_id)::int from public.menu_events e
            where coalesce(e.session_id, '') <> '' and (p_branch is null or e.branch_id = p_branch))
        )
      $fn$
    `);
    await admin.query(phase631);
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager'),
        ('ceo@nac.test', null, 'ceo')
      on conflict (email) do update set branch_id = excluded.branch_id, role = excluded.role
    `);
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, item_name_en)
      values ('item_open', 'khobar', 'Olives'), ('item_open', 'jeddah', 'Kabsa')
    `);

    await admin.query("set local role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', true)");
    const khobarTable = await admin.query("select count(*)::int as n from public.menu_events where branch_id = 'jeddah'");
    expect(khobarTable.rows[0].n).toBe(0);
    const khobarRpc = await admin.query("select public.get_bi_dashboard(null, 0) as body");
    expect(khobarRpc.rows[0].body.branch).toBe("khobar");
    expect(khobarRpc.rows[0].body.events).toBe(1);
    await admin.query("savepoint cross_rpc");
    await expect(admin.query("select public.get_bi_dashboard('jeddah', 0)")).rejects.toThrow(/branch_forbidden/);
    await admin.query("rollback to savepoint cross_rpc");
    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.staff@nac.test', true)");
    const jeddahTable = await admin.query("select count(*)::int as n from public.menu_events where branch_id = 'khobar'");
    expect(jeddahTable.rows[0].n).toBe(0);
    await admin.query("savepoint unscoped_rpc");
    await expect(admin.query("select public.get_bi_dashboard_unscoped('khobar', 0)")).rejects.toThrow(/permission denied/);
    await admin.query("rollback to savepoint unscoped_rpc");
    await admin.query("reset role");

    await admin.query("set local role anon");
    await admin.query("savepoint anon_rpc");
    await expect(admin.query("select public.get_bi_dashboard(null, 0)")).rejects.toThrow(/permission denied/);
    await admin.query("rollback to savepoint anon_rpc");
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id, metadata, item_name_en) values
        ('item_open', 'jeddah', 'guest-session-a', '{"user_agent":"spy"}'::jsonb, 'Olives'),
        ('category_open', 'riyadh', 'guest-session-a', '{"referrer":"https://secret"}'::jsonb, 'Dinner'),
        ('item_open', 'khobar', 'guest-session-b', null, 'Fries')
    `);
    await admin.query("reset role");
    const guest = await admin.query(`
      select count(*)::int as events,
             count(distinct session_id)::int as sessions,
             count(*) filter (where branch_id <> 'khobar')::int as other_branch,
             count(*) filter (where metadata is not null)::int as private_meta,
             bool_and(session_id ~ '^[0-9a-f]{64}$') as hashed
      from public.menu_events
      where session_id is not null
    `);
    expect(guest.rows[0].events).toBe(3);
    expect(guest.rows[0].sessions).toBe(2);
    expect(guest.rows[0].other_branch).toBe(0);
    expect(guest.rows[0].private_meta).toBe(0);
    expect(guest.rows[0].hashed).toBe(true);
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

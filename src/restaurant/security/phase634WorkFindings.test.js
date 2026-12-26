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

function clientConfig(env, database) {
  return {
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 5000,
  };
}

async function withDatabase(name, run) {
  const env = readLocalEnv();
  if (!env) return;
  const root = new pg.Client(clientConfig(env, "postgres"));
  await root.connect();
  await root.query(`drop database if exists ${name} with (force)`);
  await root.query(`create database ${name}`);
  await root.end();
  const admin = new pg.Client(clientConfig(env, name));
  await admin.connect();
  try {
    await run(admin);
  } finally {
    await admin.end().catch(() => {});
    const closer = new pg.Client(clientConfig(env, "postgres"));
    await closer.connect();
    await closer.query(`drop database if exists ${name} with (force)`);
    await closer.end();
  }
}

async function apply(admin, relativePath) {
  await admin.query(fs.readFileSync(path.resolve(relativePath), "utf8"));
}

test("the standalone dashboard script cannot restore a cross-branch aggregate", async () => {
  await withDatabase("nac_accept_phase634", async (admin) => {
    for (const file of [
      "scripts/local-restaurant/baseline-helpers.sql",
      "scripts/local-restaurant/phase629-menu-events.sql",
      "scripts/local-restaurant/phase630-menu-events-branch.sql",
      "scripts/local-restaurant/phase632-menu-analytics-final.sql",
      "scripts/local-restaurant/phase634-dashboard-aggregates-scope.sql",
      "supabase/analytics_dashboard_setup.sql",
    ]) {
      await apply(admin, file);
    }
    const body = await admin.query(
      "select pg_get_functiondef('public.get_dashboard_aggregates()'::regprocedure) as def",
    );
    expect(body.rows[0].def).toContain("nac_menu_staff_all_branches");
    expect(fs.readFileSync(path.resolve("supabase/analytics_dashboard_setup.sql"), "utf8"))
      .not.toContain("create or replace function public.get_dashboard_aggregates");
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager'),
        ('ceo@nac.test', null, 'ceo')
    `);
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, item_name_en) values
        ('item_open', 'khobar', 'Olives'),
        ('item_open', 'jeddah', 'Kabsa')
    `);
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    const khobar = await admin.query("select public.get_dashboard_aggregates() as body");
    expect(khobar.rows[0].body.branch_scope).toBe("khobar");
    expect(khobar.rows[0].body.total_events).toBe(1);
    expect(JSON.stringify(khobar.rows[0].body)).not.toContain("Kabsa");
    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.staff@nac.test', false)");
    const jeddah = await admin.query("select public.get_dashboard_aggregates() as body");
    expect(jeddah.rows[0].body.total_events).toBe(1);
    expect(jeddah.rows[0].body.branch_scope).toBe("jeddah");
    await admin.query("select set_config('request.jwt.claim.email', 'ceo@nac.test', false)");
    const company = await admin.query("select public.get_dashboard_aggregates() as body");
    expect(company.rows[0].body.branch_scope).toBe("all");
    expect(company.rows[0].body.total_events).toBe(2);
    await admin.query("set role anon");
    await expect(admin.query("select public.get_dashboard_aggregates()")).rejects.toThrow(/permission denied/);
  });
}, 60000);

test("new session ids are keyed pseudonyms and legacy rows are not rewritten until a local copy is confirmed", async () => {
  await withDatabase("nac_accept_phase635", async (admin) => {
    await apply(admin, "scripts/local-restaurant/baseline-helpers.sql");
    await apply(admin, "scripts/local-restaurant/phase629-menu-events.sql");
    await admin.query(`
      create table public.review_session_links (
        id uuid primary key default gen_random_uuid(),
        branch_id text not null default 'khobar',
        menu_session_id text not null,
        review_session_id text not null,
        linked_session_id text generated always as (menu_session_id) stored
      )
    `);
    await apply(admin, "scripts/local-restaurant/phase635-session-pseudonym.sql");
    await admin.query("alter table public.menu_events disable trigger menu_events_guest_row");
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id, metadata)
      values ('item_open', 'khobar', 'legacy-raw-session', '{"session_id":"legacy-raw-session","table":"4"}')
    `);
    await admin.query("alter table public.menu_events enable trigger menu_events_guest_row");
    const before = await admin.query(
      "select session_id from public.menu_events where session_id = 'legacy-raw-session'",
    );
    expect(before.rowCount).toBe(1);
    await expect(admin.query(
      "select public.menu_session_pseudonymize_local_copy('no')",
    )).rejects.toThrow(/confirm_required/);
    expect((await admin.query(
      "select count(*)::int as n from public.menu_events where session_id = 'legacy-raw-session'",
    )).rows[0].n).toBe(1);
    await admin.query("select public.menu_session_pseudonymize_local_copy('local-disposable-only')");
    const legacy = await admin.query(`
      select session_id,
        session_id = public.menu_session_pseudonym('khobar', 'legacy-raw-session') as keyed,
        session_id = encode(digest('khobar:' || 'legacy-raw-session', 'sha256'), 'hex') as predictable
      from public.menu_events
      where metadata->>'table' = '4'
    `);
    expect(legacy.rows[0].keyed).toBe(true);
    expect(legacy.rows[0].predictable).toBe(false);
    expect(legacy.rows[0].session_id).not.toBe("legacy-raw-session");

    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id, metadata)
      values ('qr_session_start', 'khobar', 'fresh-raw', '{"session_id":"fresh-raw","table":"9"}')
    `);
    const fresh = await admin.query(`
      select session_id, metadata,
        session_id = public.menu_session_pseudonym('khobar', 'fresh-raw') as keyed,
        session_id = encode(digest('khobar:' || 'fresh-raw', 'sha256'), 'hex') as predictable
      from public.menu_events
      where metadata->>'table' = '9'
    `);
    expect(fresh.rows[0].keyed).toBe(true);
    expect(fresh.rows[0].predictable).toBe(false);
    expect(fresh.rows[0].metadata.session_id).toBeUndefined();
    expect(fresh.rows[0].metadata.table).toBe("9");

    await admin.query(`
      insert into public.review_session_links (branch_id, menu_session_id, review_session_id)
      values ('khobar', 'link-raw', 'review-1')
    `);
    const link = await admin.query(`
      select menu_session_id = public.menu_session_pseudonym('khobar', 'link-raw') as keyed,
        linked_session_id = menu_session_id as copied
      from public.review_session_links
      where review_session_id = 'review-1'
    `);
    expect(link.rows[0].keyed).toBe(true);
    expect(link.rows[0].copied).toBe(true);
    const keyPrivilege = await admin.query(
      "select has_table_privilege('anon', 'public.menu_session_hash_key', 'select') as anon_select",
    );
    expect(keyPrivilege.rows[0].anon_select).toBe(false);
  });
}, 60000);

test("an unplaced menu item can be stored and stays off the guest menu until it has a section", async () => {
  await withDatabase("nac_accept_phase636", async (admin) => {
    await apply(admin, "supabase/menu_schema.sql");
    await apply(admin, "scripts/local-restaurant/phase636-unplaced-menu-items.sql");
    const category = await admin.query(`
      insert into public.categories (slug, name_en, name_ar)
      values ('daytime', 'Daytime', 'نهاري')
      returning id
    `);
    const section = await admin.query(`
      insert into public.sections (category_id, name_en, name_ar)
      values ($1, 'Mains', 'رئيسي')
      returning id
    `, [category.rows[0].id]);
    const placed = await admin.query(`
      insert into public.menu_items (section_id, name_en, name_ar, price, active)
      values ($1, 'Olives', 'زيتون', '12', true)
      returning id
    `, [section.rows[0].id]);
    const unplaced = await admin.query(`
      insert into public.menu_items (section_id, name_en, name_ar, price, active)
      values (null, 'Unplaced', 'غير', '9', false)
      returning id
    `);
    await admin.query("set role anon");
    const hidden = await admin.query(
      "select count(*)::int as n from public.menu_items where id = $1",
      [unplaced.rows[0].id],
    );
    const visiblePlaced = await admin.query(
      "select name_en from public.menu_items where id = $1",
      [placed.rows[0].id],
    );
    expect(hidden.rows[0].n).toBe(0);
    expect(visiblePlaced.rows[0].name_en).toBe("Olives");
    await admin.query("set role postgres");
    await admin.query(
      "update public.menu_items set active = true where id = $1",
      [unplaced.rows[0].id],
    );
    await admin.query("set role anon");
    expect((await admin.query(
      "select count(*)::int as n from public.menu_items where id = $1",
      [unplaced.rows[0].id],
    )).rows[0].n).toBe(0);
    await admin.query("set role postgres");
    await admin.query(
      "update public.menu_items set section_id = $2 where id = $1",
      [unplaced.rows[0].id, section.rows[0].id],
    );
    await admin.query("set role anon");
    const assigned = await admin.query(
      "select name_en from public.menu_items where id = $1",
      [unplaced.rows[0].id],
    );
    expect(assigned.rows[0].name_en).toBe("Unplaced");
    expect((await admin.query(
      "select count(*)::int as n from public.menu_items where id = $1",
      [placed.rows[0].id],
    )).rows[0].n).toBe(1);
  });
}, 60000);

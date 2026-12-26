import crypto from "crypto";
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

function sessionHash(branch, raw) {
  return crypto.createHash("sha256").update(`${branch}:${raw}`).digest("hex");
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

async function applyFile(admin, relativePath) {
  const sql = fs.readFileSync(path.resolve(relativePath), "utf8");
  try {
    await admin.query(sql);
  } catch (error) {
    throw new Error(`${relativePath}: ${error.message}`);
  }
}

test("phase632 runs after legacy analytics and blocks the branch bypass", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_phase632";
  const root = new pg.Client(clientConfig(env, "postgres"));
  await root.connect();
  await root.query(`drop database if exists ${database} with (force)`);
  await root.query(`create database ${database}`);
  await root.end();

  const admin = new pg.Client(clientConfig(env, database));
  await admin.connect();
  try {
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (!exists.rowCount) await admin.query(`create role ${roleName} nologin`);
    }
    const legacyFirst = [
      "scripts/local-restaurant/baseline-helpers.sql",
      "scripts/local-restaurant/phase629-menu-events.sql",
      "scripts/local-restaurant/phase630-menu-events-branch.sql",
      "scripts/local-restaurant/phase631-menu-analytics-scope.sql",
      "supabase/analytics_visibility_business_day_upgrade.sql",
      "supabase/migrations/20260523143000_category_nav_bi_events_upgrade.sql",
      "supabase/session_analytics_optimization.sql",
      "supabase/session_analytics_rollup.sql",
      "supabase/migrations/20260602120000_operational_dashboard_integrity.sql",
      "supabase/migrations/20260602140000_canonical_menu_sessions.sql",
      "supabase/migrations/20260602150000_session_rollup_funnel.sql",
    ];
    for (const file of legacyFirst) await applyFile(admin, file);
    await admin.query(`
      create table if not exists public.foodics_sales_items (
        branch_id text,
        quantity_sold numeric,
        net_sales numeric,
        period_start date,
        period_end date,
        created_at timestamptz default now()
      )
    `);
    await applyFile(admin, "supabase/unified_restaurant_intelligence.sql");
    await admin.query(`
      drop policy if exists "authenticated_select_menu_events" on public.menu_events;
      create policy "authenticated_select_menu_events"
        on public.menu_events for select to authenticated using (true);
      drop policy if exists "menu_events_insert_anon_authenticated" on public.menu_events;
      create policy "menu_events_insert_anon_authenticated"
        on public.menu_events for insert to anon, authenticated with check (true);
      drop policy if exists review_links_anon_insert on public.review_session_links;
      create policy review_links_anon_insert
        on public.review_session_links for insert to anon, authenticated with check (true);
      drop policy if exists review_links_auth_select on public.review_session_links;
      create policy review_links_auth_select
        on public.review_session_links for select to authenticated using (true);
    `);
    await applyFile(admin, "scripts/local-restaurant/phase632-menu-analytics-final.sql");

    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager'),
        ('ceo@nac.test', null, 'ceo')
    `);
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id, metadata, item_name_en) values
        ('qr_session_start', 'khobar', 'sess-a', '{"guest":"khobar-ok"}', 'Olives'),
        ('category_open', 'khobar', 'sess-a', null, null),
        ('category_open', 'khobar', 'sess-b', null, null),
        ('category_open', 'khobar', 'sess-c', null, null),
        ('qr_session_start', 'khobar', 'sess-d', null, null),
        ('qr_session_start', 'khobar', 'sess-d', null, null),
        ('qr_session_start', 'jeddah', 'sess-e', '{"guest":"jeddah-secret"}', 'Kabsa'),
        ('category_open', 'jeddah', 'sess-e', '{"guest":"jeddah-secret"}', 'Kabsa')
    `);

    const permissive = await admin.query(`
      select polname from pg_policy
      where polrelid = 'public.menu_events'::regclass
        and polname in ('authenticated_select_menu_events', 'menu_events_insert_anon_authenticated')
    `);
    expect(permissive.rows).toEqual([]);
    const reviewPolicies = await admin.query(`
      select polname,
        pg_get_expr(polqual, polrelid) as using_expr,
        pg_get_expr(polwithcheck, polrelid) as check_expr
      from pg_policy
      where polrelid = 'public.review_session_links'::regclass
    `);
    expect(reviewPolicies.rows.length).toBeGreaterThan(0);
    for (const policy of reviewPolicies.rows) {
      expect(policy.using_expr).not.toBe("true");
      expect(policy.check_expr).not.toBe("true");
    }

    const stored = await admin.query(`
      select session_id from public.menu_events
      where branch_id = 'khobar' and item_name_en = 'Olives'
    `);
    expect(stored.rows[0].session_id).toBe(sessionHash("khobar", "sess-a"));
    expect(stored.rows[0].session_id).not.toBe("sess-a");

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    const khobarTable = await admin.query("select count(*)::int as n from public.menu_events where branch_id = 'jeddah'");
    expect(khobarTable.rows[0].n).toBe(0);

    const rollup = await admin.query("select public.get_bi_dashboard_from_rollup(null, 0) as body");
    const rollupBody = rollup.rows[0].body;
    expect(rollupBody.total_sessions).toBe(4);
    expect(rollupBody.today_qr_sessions).toBe(2);
    expect(rollupBody.by_event_type.qr_session_start).toBe(3);
    expect(rollupBody.funnel.qr_scans).toBe(2);
    expect(rollupBody.funnel.category_opens).toBe(3);
    expect(rollupBody.funnel.distinct_session_hashes).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(rollupBody, "bounce_sessions")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(rollupBody, "deep_sessions")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(rollupBody, "returning_sessions")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(rollupBody, "today_unique_sessions")).toBe(false);
    expect(JSON.stringify(rollupBody)).not.toContain("jeddah");

    const sessionRollup = await admin.query("select public.get_session_analytics_from_rollup(null, 0) as body");
    expect(sessionRollup.rows[0].body.total_sessions).toBe(4);
    expect(sessionRollup.rows[0].body.today_qr_sessions).toBe(2);
    expect(sessionRollup.rows[0].body.funnel.category_opens).toBe(3);
    expect(Object.prototype.hasOwnProperty.call(sessionRollup.rows[0].body, "bounce_sessions")).toBe(false);

    const dashboard = await admin.query("select public.get_bi_dashboard(null, 0) as body");
    expect(dashboard.rows[0].body.today_qr_sessions).toBe(2);

    const feed = await admin.query("select public.get_session_analytics_feed(null, 0, 45) as body");
    expect(JSON.stringify(feed.rows[0].body)).not.toContain("jeddah-secret");
    expect(JSON.stringify(feed.rows[0].body)).toContain("khobar-ok");

    await expect(admin.query("select public.get_bi_dashboard('jeddah', 0)")).rejects.toThrow(/branch_forbidden/);
    await expect(admin.query("select public.get_bi_dashboard_from_rollup('jeddah', 24)")).rejects.toThrow(/branch_forbidden/);
    await expect(admin.query("select public.get_session_analytics_from_rollup('jeddah', 24)")).rejects.toThrow(/branch_forbidden/);
    await expect(admin.query("select public.get_session_analytics_feed('jeddah', 24, 45)")).rejects.toThrow(/branch_forbidden/);
    await expect(admin.query("select public.get_branch_comparison(24)")).rejects.toThrow(/branch_forbidden/);

    await admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id)
      values ('qr_session_start', 'khobar', 'raw-khobar-token')
    `);
    await expect(admin.query(`
      insert into public.menu_events (event_type, branch_id, session_id)
      values ('qr_session_start', 'jeddah', 'raw-cross-token')
    `)).rejects.toThrow();

    await admin.query("set role postgres");
    const authedHash = await admin.query(
      "select session_id from public.menu_events where session_id = $1",
      [sessionHash("khobar", "raw-khobar-token")],
    );
    expect(authedHash.rowCount).toBe(1);
    const rawLeft = await admin.query(
      "select count(*)::int as n from public.menu_events where session_id in ('raw-khobar-token', 'raw-cross-token', 'sess-a')",
    );
    expect(rawLeft.rows[0].n).toBe(0);

    await admin.query("alter table public.review_session_links disable trigger review_session_links_guard");
    await admin.query(`
      insert into public.review_session_links (branch_id, menu_session_id, review_session_id)
      values ('jeddah', 'jeddah-raw-session', 'review-jeddah')
    `);
    await admin.query("alter table public.review_session_links enable trigger review_session_links_guard");

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    const leaked = await admin.query(
      "select count(*)::int as n from public.review_session_links where menu_session_id = 'jeddah-raw-session'",
    );
    expect(leaked.rows[0].n).toBe(0);
    await admin.query(`
      insert into public.review_session_links (branch_id, menu_session_id, review_session_id)
      values ('khobar', 'khobar-raw-session', 'review-khobar')
    `);
    await expect(admin.query(`
      insert into public.review_session_links (branch_id, menu_session_id, review_session_id)
      values ('jeddah', 'another-raw-session', 'review-cross')
    `)).rejects.toThrow();
    const ownLink = await admin.query(
      "select menu_session_id from public.review_session_links where review_session_id = 'review-khobar'",
    );
    expect(ownLink.rows[0].menu_session_id).toBe(sessionHash("khobar", "khobar-raw-session"));

    await admin.query("select set_config('request.jwt.claim.email', 'ceo@nac.test', false)");
    const comparison = await admin.query("select public.get_branch_comparison(24) as body");
    expect(JSON.stringify(comparison.rows[0].body)).toContain("jeddah");
    await expect(admin.query("select public.get_bi_dashboard(null, 0)")).rejects.toThrow(/branch_forbidden/);

    await admin.query("set role anon");
    await expect(admin.query("select public.get_bi_dashboard(null, 0)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_bi_dashboard_from_rollup(null, 24)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_session_analytics_from_rollup(null, 24)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_session_analytics_feed(null, 24, 45)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_branch_comparison(24)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select count(*) from public.menu_events")).rejects.toThrow(/permission denied/);
  } finally {
    await admin.end().catch(() => {});
    const closer = new pg.Client(clientConfig(env, "postgres"));
    await closer.connect();
    await closer.query(`drop database if exists ${database} with (force)`);
    await closer.end();
  }
}, 120000);

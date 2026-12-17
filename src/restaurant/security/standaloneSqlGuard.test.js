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

const standaloneFiles = [
  "supabase/analytics_visibility_business_day_upgrade.sql",
  "supabase/session_analytics_optimization.sql",
  "supabase/session_analytics_rollup.sql",
  "supabase/unified_restaurant_intelligence.sql",
  "supabase/intelligence_query_optimization.sql",
  "supabase/security_hardening_2026_05_23.sql",
];

test("standalone analytics SQL cannot restore a cross-branch read or an anonymous execute", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_standalone_guard";
  const config = {
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 5000,
  };
  const root = new pg.Client({ ...config, database: "postgres" });
  await root.connect();
  await root.query(`drop database if exists ${database} with (force)`);
  await root.query(`create database ${database}`);
  await root.end();
  const admin = new pg.Client({ ...config, database });
  await admin.connect();
  try {
    for (const file of [
      "scripts/local-restaurant/baseline-helpers.sql",
      "scripts/local-restaurant/phase629-menu-events.sql",
      "scripts/local-restaurant/phase630-menu-events-branch.sql",
      "scripts/local-restaurant/phase632-menu-analytics-final.sql",
      "scripts/local-restaurant/phase634-dashboard-aggregates-scope.sql",
      "scripts/local-restaurant/phase635-session-pseudonym.sql",
      ...standaloneFiles,
      "scripts/local-restaurant/phase637-review-event-pseudonym.sql",
    ]) {
      try {
        await admin.query(fs.readFileSync(path.resolve(file), "utf8"));
      } catch (error) {
        throw new Error(`${file}: ${error.message}`);
      }
    }
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager'),
        ('ceo@nac.test', null, 'ceo')
    `);
    await admin.query(`
      insert into public.menu_events (event_type, branch_id, item_name_en, metadata) values
        ('item_open', 'khobar', 'Olives', '{"table":"khobar"}'),
        ('item_open', 'jeddah', 'Kabsa', '{"table":"jeddah","session_id":"jeddah-raw"}')
    `);
    await admin.query(`
      insert into public.review_events (
        event_type, branch_id, review_session_id, session_id, metadata, business_day_key
      ) values (
        'review_generate', 'khobar', 'review-khobar', 'menu-raw-khobar',
        '{"linked_session_id":"menu-raw-khobar","table":"4"}', current_date
      )
    `);
    const stored = await admin.query(`
      select session_id,
        session_id = public.menu_session_pseudonym('khobar', 'menu-raw-khobar') as keyed,
        metadata
      from public.review_events
      where review_session_id = 'review-khobar'
    `);
    expect(stored.rows[0].keyed).toBe(true);
    expect(stored.rows[0].session_id).not.toBe("menu-raw-khobar");
    expect(stored.rows[0].metadata.linked_session_id).toBeUndefined();
    expect(JSON.stringify(stored.rows[0].metadata)).not.toContain("menu-raw-khobar");
    await admin.query(`
      insert into public.review_events (
        event_type, branch_id, review_session_id, session_id, business_day_key
      ) values ('review_generate', 'jeddah', 'review-jeddah', 'menu-raw-jeddah', current_date)
    `);
    await admin.query(`
      insert into public.review_portal_staff (branch_id, employee_name, role, url_slug)
      values ('jeddah', 'Jeddah Host', 'waiter', 'jeddah-host')
      on conflict (branch_id, url_slug) do nothing
    `);
    const serverRefresh = await admin.query("select public.refresh_menu_events_daily_rollup(1) as n");
    expect(Number(serverRefresh.rows[0].n)).toBeGreaterThanOrEqual(0);

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    const dashboard = await admin.query("select public.get_bi_dashboard(null, 0) as body");
    expect(dashboard.rows[0].body.total_events).toBe(1);
    expect(JSON.stringify(dashboard.rows[0].body)).not.toContain("Kabsa");
    await expect(admin.query("select public.get_bi_dashboard('jeddah', 0)")).rejects.toThrow(/branch_forbidden/);
    const session = await admin.query("select public.get_session_analytics(null, 0) as body");
    expect(session.rows[0].body.total_events).toBe(1);
    expect(JSON.stringify(session.rows[0].body)).not.toContain("jeddah");
    const feed = await admin.query("select public.get_session_analytics_feed(null, 0, 20) as body");
    expect(JSON.stringify(feed.rows[0].body)).not.toContain("jeddah");
    expect(JSON.stringify(feed.rows[0].body)).not.toContain("jeddah-raw");
    const rollup = await admin.query("select public.get_bi_dashboard_from_rollup(null, 0) as body");
    expect(rollup.rows[0].body.total_events).toBe(1);
    expect(JSON.stringify(rollup.rows[0].body)).not.toContain("jeddah");
    await expect(admin.query("select public.get_branch_comparison(24)")).rejects.toThrow(/branch_forbidden/);
    await expect(admin.query("select public.get_branch_comparison_from_rollup(24)")).rejects.toThrow(/branch_forbidden/);
    const reviews = await admin.query("select count(*)::int as n from public.review_events where branch_id = 'jeddah'");
    expect(reviews.rows[0].n).toBe(0);
    const ownReview = await admin.query("select session_id from public.review_events where branch_id = 'khobar'");
    expect(ownReview.rows[0].session_id).not.toBe("menu-raw-khobar");
    const view = await admin.query("select branch_id, name from public.menu_item_visibility_stats");
    expect(view.rows.map((row) => row.name)).toContain("Olives");
    expect(view.rows.map((row) => row.name)).not.toContain("Kabsa");
    expect(view.rows.every((row) => row.branch_id === "khobar")).toBe(true);
    const staff = await admin.query("select employee_name from public.review_portal_staff");
    expect(staff.rows.map((row) => row.employee_name)).not.toContain("Jeddah Host");
    await expect(admin.query(
      "insert into public.review_portal_staff (branch_id, employee_name, url_slug) values ('jeddah', 'Planted', 'planted')",
    )).rejects.toThrow(/row-level security|42501/);
    const updated = await admin.query("update public.review_portal_staff set employee_name = 'Changed' where branch_id = 'jeddah'");
    expect(updated.rowCount).toBe(0);
    const deleted = await admin.query("delete from public.review_portal_staff where branch_id = 'jeddah'");
    expect(deleted.rowCount).toBe(0);
    await expect(admin.query("select public.refresh_menu_events_daily_rollup(1)")).rejects.toThrow(/permission denied/);

    await admin.query("select set_config('request.jwt.claim.email', 'ceo@nac.test', false)");
    const company = await admin.query("select public.get_branch_comparison(24) as body");
    expect(JSON.stringify(company.rows[0].body)).toContain("jeddah");

    await admin.query("set role anon");
    await expect(admin.query("select public.get_bi_dashboard(null, 0)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_review_intelligence(null, 24)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_branch_comparison(24)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.get_unified_business_day_summary(null, null)")).rejects.toThrow(/permission denied/);
    await expect(admin.query("select public.refresh_menu_events_daily_rollup(1)")).rejects.toThrow(/permission denied/);
    const anonStaff = await admin.query("select count(*)::int as n from public.review_portal_staff where branch_id = 'jeddah'");
    expect(anonStaff.rows[0].n).toBe(0);
  } finally {
    await admin.end().catch(() => {});
    const closer = new pg.Client({ ...config, database: "postgres" });
    await closer.connect();
    await closer.query(`drop database if exists ${database} with (force)`);
    await closer.end();
  }
}, 120000);

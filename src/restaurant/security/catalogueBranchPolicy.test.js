import { execFileSync } from "child_process";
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

test("final policies keep catalogue rows in branch and allow only guest impression metadata", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_catalogue_meta";
  execFileSync("node", [
    "scripts/local-restaurant/combined-schema-probe.mjs",
    `--database=${database}`,
    "--keep",
  ], { stdio: "pipe" });
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    database,
  });
  await admin.connect();
  try {
    const bypass = await admin.query(`
      select count(*)::int as n
      from pg_policies
      where schemaname = 'public'
        and tablename = 'menu_items'
        and policyname = 'Authenticated full access to menu items'
    `);
    expect(bypass.rows[0].n).toBe(0);

    const category = await admin.query(`
      insert into public.categories (slug, name_en, name_ar, branch_id)
      values ('cat-khobar', 'Khobar Cat', 'الخبر', 'khobar')
      returning id
    `);
    const section = await admin.query(
      `insert into public.sections (category_id, name_en, name_ar, branch_id)
       values ($1, 'Khobar Mains', 'رئيسي', 'khobar') returning id`,
      [category.rows[0].id],
    );
    const jeddahCategory = await admin.query(`
      insert into public.categories (slug, name_en, name_ar, branch_id)
      values ('cat-jeddah', 'Jeddah Cat', 'جدة', 'jeddah')
      returning id
    `);
    const jeddahSection = await admin.query(
      `insert into public.sections (category_id, name_en, name_ar, branch_id)
       values ($1, 'Jeddah Mains', 'رئيسي', 'jeddah') returning id`,
      [jeddahCategory.rows[0].id],
    );
    await admin.query(
      `insert into public.menu_items (section_id, name_en, name_ar, price, active, branch_id)
       values ($1, 'Khobar Olives', 'زيتون', '10', true, 'khobar')`,
      [section.rows[0].id],
    );
    await admin.query(
      `insert into public.menu_items (section_id, name_en, name_ar, price, active, branch_id)
       values ($1, 'Jeddah Kabsa', 'كبسة', '20', true, 'jeddah')`,
      [jeddahSection.rows[0].id],
    );
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.menu@nac.test', 'khobar', 'manager'),
        ('jeddah.menu@nac.test', 'jeddah', 'manager'),
        ('ceo.menu@nac.test', null, 'ceo')
      on conflict (email) do update set branch_id = excluded.branch_id, role = excluded.role
    `);
    await admin.query(`
      insert into public.menu_branch_settings (branch_id, settings) values
        ('khobar', '{"label":"khobar"}'),
        ('jeddah', '{"label":"jeddah"}')
      on conflict (branch_id) do update set settings = excluded.settings
    `);

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.menu@nac.test', false)");
    const khobarSees = await admin.query("select name_en from public.menu_items order by name_en");
    expect(khobarSees.rows.map((row) => row.name_en)).toEqual(["Khobar Olives"]);
    const khobarCatalogue = await admin.query(`
      select name_en from public.categories where slug in ('cat-khobar', 'cat-jeddah')
      union all
      select name_en from public.sections where name_en in ('Khobar Mains', 'Jeddah Mains')
      order by name_en
    `);
    expect(khobarCatalogue.rows.map((row) => row.name_en)).toEqual(["Khobar Cat", "Khobar Mains"]);
    const khobarStaff = await admin.query("select count(*)::int as n from public.menu_staff_scope where branch_id = 'jeddah'");
    expect(khobarStaff.rows[0].n).toBe(0);
    const khobarSettings = await admin.query("select count(*)::int as n from public.menu_branch_settings where branch_id = 'jeddah'");
    expect(khobarSettings.rows[0].n).toBe(0);
    await expect(admin.query(
      `insert into public.menu_items (section_id, name_en, name_ar, price, active, branch_id)
       values ($1, 'Planted Jeddah', 'جدة', '1', true, 'jeddah')`,
      [jeddahSection.rows[0].id],
    )).rejects.toThrow(/row-level security|42501/);
    await admin.query("reset role");

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'ceo.menu@nac.test', false)");
    const companySees = await admin.query("select name_en from public.menu_items order by name_en");
    expect(companySees.rows.map((row) => row.name_en)).toEqual(["Jeddah Kabsa", "Khobar Olives"]);
    const companyCatalogue = await admin.query(`
      select name_en from public.categories where slug in ('cat-khobar', 'cat-jeddah')
      union all
      select name_en from public.sections where name_en in ('Khobar Mains', 'Jeddah Mains')
      order by name_en
    `);
    expect(companyCatalogue.rows.map((row) => row.name_en)).toEqual([
      "Jeddah Cat",
      "Jeddah Mains",
      "Khobar Cat",
      "Khobar Mains",
    ]);
    const companyStaff = await admin.query("select count(*)::int as n from public.menu_staff_scope where branch_id = 'jeddah'");
    expect(companyStaff.rows[0].n).toBeGreaterThan(0);
    await admin.query("reset role");

    await admin.query("set role anon");
    const anonSees = await admin.query("select name_en from public.menu_items order by name_en");
    expect(anonSees.rows.map((row) => row.name_en)).toEqual(["Khobar Olives"]);
    const anonCatalogue = await admin.query(`
      select name_en from public.categories where slug in ('cat-khobar', 'cat-jeddah')
      union all
      select name_en from public.sections where name_en in ('Khobar Mains', 'Jeddah Mains')
      order by name_en
    `);
    expect(anonCatalogue.rows.map((row) => row.name_en)).toEqual(["Khobar Cat", "Khobar Mains"]);
    await admin.query("reset role");

    const privilegeSql = `
      select
        has_table_privilege('anon', 'public.menu_session_hash_key', 'select') as key_anon_read,
        has_table_privilege('anon', 'public.menu_session_hash_key', 'insert') as key_anon_write,
        has_table_privilege('authenticated', 'public.menu_session_hash_key', 'select') as key_auth_read,
        has_table_privilege('authenticated', 'public.menu_session_hash_key', 'update') as key_auth_write,
        has_table_privilege('anon', 'public.menu_events_daily_rollup', 'select') as rollup_anon,
        has_table_privilege('authenticated', 'public.menu_events_daily_rollup', 'select') as rollup_auth,
        has_table_privilege('authenticated', 'public.menu_events_daily_rollup', 'insert') as rollup_auth_write
    `;
    const beforeGrant = await admin.query(privilegeSql);
    expect(beforeGrant.rows[0]).toEqual({
      key_anon_read: false,
      key_anon_write: false,
      key_auth_read: false,
      key_auth_write: false,
      rollup_anon: false,
      rollup_auth: false,
      rollup_auth_write: false,
    });
    await admin.query(`
      grant select, insert, update, delete on public.menu_session_hash_key to anon, authenticated;
      grant select, insert, update, delete on public.menu_events_daily_rollup to anon, authenticated;
    `);

    await admin.query(fs.readFileSync(path.resolve("supabase/menu_schema.sql"), "utf8"));
    const afterGrant = await admin.query(privilegeSql);
    expect(afterGrant.rows[0]).toEqual(beforeGrant.rows[0]);
    await admin.query("set role anon");
    const afterRerun = await admin.query(`
      select name_en from public.categories where slug in ('cat-khobar', 'cat-jeddah')
      union all
      select name_en from public.sections where name_en in ('Khobar Mains', 'Jeddah Mains')
      order by name_en
    `);
    expect(afterRerun.rows.map((row) => row.name_en)).toEqual(["Khobar Cat", "Khobar Mains"]);
    await admin.query("reset role");
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.menu@nac.test', false)");
    const settingsAfter = await admin.query("select count(*)::int as n from public.menu_branch_settings where branch_id = 'jeddah'");
    expect(settingsAfter.rows[0].n).toBe(0);
    const ownSettings = await admin.query("select branch_id from public.menu_branch_settings where branch_id = 'khobar'");
    expect(ownSettings.rows.map((row) => row.branch_id)).toEqual(["khobar"]);
    await admin.query("reset role");
    const openBranchPolicies = await admin.query(`
      select count(*)::int as n
      from pg_policies p
      where p.schemaname = 'public'
        and (coalesce(p.qual, '') ~* '^[\\s()]*true[\\s()]*$'
          or coalesce(p.with_check, '') ~* '^[\\s()]*true[\\s()]*$')
        and (p.roles && array['anon','authenticated','public']::name[])
        and exists (
          select 1 from information_schema.columns c
          where c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'branch_id'
        )
    `);
    expect(openBranchPolicies.rows[0].n).toBe(0);

    await admin.query("set role anon");
    await admin.query(
      `insert into public.review_events (event_type, branch_id, review_session_id, session_id)
       values ('qr_scan', 'jeddah', 'qr-accept-1', 'raw-review-session')`,
    );
    for (const eventType of ["review_page_open", "copy_review", "google_redirect", "review_language_change"]) {
      await admin.query(
        `insert into public.review_events (event_type, branch_id, review_session_id)
         values ($1, 'khobar', $2)`,
        [eventType, `review-client-${eventType}`],
      );
    }
    await expect(admin.query("select count(*)::int as n from public.review_events")).rejects.toThrow(/permission denied/i);
    await admin.query("reset role");
    const qrRow = await admin.query(
      "select event_type, branch_id, session_id from public.review_events where review_session_id = 'qr-accept-1'",
    );
    expect(qrRow.rows[0].event_type).toBe("qr_scan");
    expect(qrRow.rows[0].branch_id).toBe("khobar");
    expect(qrRow.rows[0].session_id).toBeTruthy();
    expect(qrRow.rows[0].session_id).not.toBe("raw-review-session");
    await admin.query(
      `insert into public.review_events (event_type, branch_id, review_session_id)
       values ('review_copy', 'khobar', 'legacy-review-copy')`,
    );
    await expect(admin.query(
      `insert into public.review_events (event_type, branch_id, review_session_id)
       values ('not_a_review_event', 'khobar', 'bad-event')`,
    )).rejects.toThrow(/review_events_event_type_check/);
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.menu@nac.test', false)");
    await admin.query(
      `insert into public.review_events (event_type, branch_id, review_session_id)
       values ('qr_scan', 'jeddah', 'qr-jeddah-forced')`,
    );
    const khobarReviewRead = await admin.query(
      "select count(*)::int as n from public.review_events where review_session_id = 'qr-accept-1'",
    );
    expect(khobarReviewRead.rows[0].n).toBe(1);
    await admin.query("reset role");
    const forcedBranch = await admin.query(
      "select branch_id from public.review_events where review_session_id = 'qr-jeddah-forced'",
    );
    expect(forcedBranch.rows[0].branch_id).toBe("khobar");
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.menu@nac.test', false)");
    const jeddahReviewRead = await admin.query(
      "select count(*)::int as n from public.review_events where review_session_id = 'qr-accept-1'",
    );
    expect(jeddahReviewRead.rows[0].n).toBe(0);
    await admin.query("reset role");
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'ceo.menu@nac.test', false)");
    const companyReviewRead = await admin.query(
      "select count(*)::int as n from public.review_events where review_session_id in ('qr-accept-1', 'qr-jeddah-forced')",
    );
    expect(companyReviewRead.rows[0].n).toBe(2);
    await admin.query("reset role");

    const raw = "raw-impression-session";
    await admin.query("set role anon");
    await admin.query(
      `insert into public.menu_events (event_type, branch_id, session_id, item_name_en, metadata)
       values ('item_impression_end', 'jeddah', $1, 'Impression', $2::jsonb)`,
      [raw, JSON.stringify({
        visible_duration_ms: 9000,
        device_type: "mobile",
        page_path: "https://example.test/menu",
        user_agent: "Mozilla/5.0",
        session_id: raw,
        linked_session_id: raw,
        email: "guest@example.test",
      })],
    );
    await admin.query("reset role");
    const impression = await admin.query(
      `select branch_id, metadata, session_id,
         session_id = public.menu_session_pseudonym('khobar', $1) as keyed
       from public.menu_events
       where item_name_en = 'Impression'`,
      [raw],
    );
    expect(impression.rows[0].branch_id).toBe("khobar");
    expect(impression.rows[0].keyed).toBe(true);
    expect(impression.rows[0].session_id).not.toBe(raw);
    expect(impression.rows[0].metadata.visible_duration_ms).toBe(9000);
    expect(impression.rows[0].metadata.device_type).toBe("mobile");
    expect(JSON.stringify(impression.rows[0].metadata)).not.toContain(raw);
    expect(JSON.stringify(impression.rows[0].metadata)).not.toContain("example.test");
    expect(JSON.stringify(impression.rows[0].metadata)).not.toContain("Mozilla");

    const openReview = await admin.query(`
      select count(*)::int as n
      from pg_policies
      where schemaname = 'public'
        and tablename = 'review_events'
        and (qual = 'true' or with_check = 'true')
    `);
    expect(openReview.rows[0].n).toBe(0);
  } finally {
    await admin.end().catch(() => {});
    const closer = new pg.Client({
      host: "127.0.0.1",
      port: Number(env.LOCAL_DB_PORT),
      user: "postgres",
      password: env.LOCAL_DB_PASSWORD,
      database: "postgres",
    });
    await closer.connect();
    await closer.query(`drop database if exists ${database} with (force)`);
    await closer.end();
  }
}, 180000);

import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import pg from "pg";
import { buildReviewEventPayload } from "../../lib/reviewAnalytics";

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

test("the full sequence stores a keyed review session id and does not rewrite hosted rows", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_review_seq";
  execFileSync("node", [
    "scripts/local-restaurant/replay-migration-sequence.mjs",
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
    const trigger = await admin.query(`
      select 1
      from pg_trigger
      where tgname = 'review_events_guest_row'
        and tgrelid = 'public.review_events'::regclass
        and not tgisinternal
    `);
    expect(trigger.rowCount).toBe(1);

    localStorage.setItem("nac_menu_session_id", "raw-menu-session-from-app");
    const payload = buildReviewEventPayload({
      event_type: "review_generate",
      branch_id: "khobar",
      review_session_id: "review-app-path",
      metadata: { linked_session_id: "raw-menu-session-from-app", table: "4" },
    });
    expect(payload.session_id).toBe("raw-menu-session-from-app");
    expect(payload.metadata.linked_session_id).toBeUndefined();

    await admin.query("set role anon");
    await admin.query(
      `insert into public.review_events (
        event_type, branch_id, employee_name, employee_role, store_name, review_session_id,
        session_id, language, generated_text_length, device_type, user_agent, source_url,
        business_day_key, metadata
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb
      )`,
      [
        payload.event_type,
        payload.branch_id,
        payload.employee_name,
        payload.employee_role,
        payload.store_name,
        payload.review_session_id,
        payload.session_id,
        payload.language,
        payload.generated_text_length,
        payload.device_type,
        payload.user_agent,
        payload.source_url,
        payload.business_day_key,
        JSON.stringify({ ...payload.metadata, linked_session_id: payload.session_id }),
      ],
    );
    await admin.query("reset role");
    const stored = await admin.query(`
      select session_id,
        session_id = public.menu_session_pseudonym('khobar', 'raw-menu-session-from-app') as keyed,
        metadata
      from public.review_events
      where review_session_id = 'review-app-path'
    `);
    expect(stored.rows[0].keyed).toBe(true);
    expect(stored.rows[0].session_id).not.toBe("raw-menu-session-from-app");
    expect(JSON.stringify(stored.rows[0].metadata)).not.toContain("raw-menu-session-from-app");

    await admin.query("set session_replication_role = replica");
    await admin.query(`
      insert into public.review_events (
        event_type, branch_id, review_session_id, session_id, metadata, business_day_key
      ) values (
        'review_generate', 'khobar', 'legacy-hosted-shape', 'legacy-raw-session',
        '{"linked_session_id":"legacy-raw-session"}', current_date
      )
    `);
    await admin.query("set session_replication_role = origin");
    await expect(admin.query("select public.review_events_pseudonymize_local_copy('no')")).rejects.toThrow(/confirm_required/);
    const legacy = await admin.query(`
      select session_id, metadata->>'linked_session_id' as linked
      from public.review_events
      where review_session_id = 'legacy-hosted-shape'
    `);
    expect(legacy.rows[0].session_id).toBe("legacy-raw-session");
    expect(legacy.rows[0].linked).toBe("legacy-raw-session");

    for (const file of [
      "supabase/unified_restaurant_intelligence.sql",
      "supabase/security_hardening_2026_05_23.sql",
    ]) {
      await admin.query(fs.readFileSync(path.resolve(file), "utf8"));
    }
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager')
      on conflict (email) do update set branch_id = excluded.branch_id, role = excluded.role
    `);
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    await admin.query(`
      insert into public.review_events (
        event_type, branch_id, review_session_id, session_id, business_day_key
      ) values ('review_generate', 'jeddah', 'khobar-tried-jeddah', 'raw-cross-branch', current_date)
    `);
    await admin.query("reset role");
    const cross = await admin.query(`
      select branch_id
      from public.review_events
      where review_session_id = 'khobar-tried-jeddah'
    `);
    expect(cross.rows).toHaveLength(1);
    expect(cross.rows[0].branch_id).toBe("khobar");
    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.staff@nac.test', false)");
    const visibleToJeddah = await admin.query(`
      select count(*)::int as n
      from public.review_events
      where review_session_id = 'khobar-tried-jeddah'
    `);
    expect(visibleToJeddah.rows[0].n).toBe(0);
    await admin.query("reset role");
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

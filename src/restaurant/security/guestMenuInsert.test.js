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

const rawSession = "raw-guest-session-id";

test("anonymous guest menu inserts succeed on Khobar after the full sequence", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_guest_menu";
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
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role) values
        ('khobar.staff@nac.test', 'khobar', 'manager'),
        ('jeddah.staff@nac.test', 'jeddah', 'manager')
    `);
    await admin.query("set role anon");
    await admin.query(
      `insert into public.menu_events (
        event_type, branch_id, session_id, language, category_id, item_name_en, metadata
      ) values (
        'item_open', 'jeddah', $1, 'en', 'mains', 'Olives',
        $2::jsonb
      )`,
      [
        rawSession,
        JSON.stringify({
          page_path: "/menu",
          referrer: null,
          user_agent: "jest",
          device_type: "mobile",
          session_id: rawSession,
          linked_session_id: rawSession,
        }),
      ],
    );
    await admin.query("reset role");
    const stored = await admin.query(
      `select branch_id, metadata, session_id,
        session_id = public.menu_session_pseudonym('khobar', $1) as keyed
      from public.menu_events
      where item_name_en = 'Olives'`,
      [rawSession],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].branch_id).toBe("khobar");
    expect(stored.rows[0].metadata).toEqual({ device_type: "mobile" });
    expect(JSON.stringify(stored.rows[0].metadata)).not.toContain(rawSession);
    expect(JSON.stringify(stored.rows[0].metadata)).not.toContain("jest");
    expect(stored.rows[0].keyed).toBe(true);
    expect(stored.rows[0].session_id).not.toBe(rawSession);
    expect(stored.rows[0].session_id).toMatch(/^[0-9a-f]{64}$/);

    await admin.query("set role anon");
    await expect(admin.query("select count(*) from public.menu_events")).rejects.toThrow(/permission denied/);
    await admin.query("reset role");

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    await expect(admin.query(
      `insert into public.menu_events (event_type, branch_id, session_id, item_name_en)
       values ('item_open', 'jeddah', 'staff-raw-session', 'Kabsa')`,
    )).rejects.toThrow(/row-level security|42501/);
    await admin.query(
      `insert into public.menu_events (event_type, branch_id, session_id, item_name_en, metadata)
       values ('item_open', 'khobar', 'staff-raw-session', 'Hummus', '{"linked_session_id":"staff-raw-session","table":"4"}')`,
    );
    await admin.query("reset role");
    const staffRow = await admin.query(
      `select branch_id, session_id, metadata
       from public.menu_events
       where item_name_en = 'Hummus'`,
    );
    expect(staffRow.rows[0].branch_id).toBe("khobar");
    expect(staffRow.rows[0].session_id).not.toBe("staff-raw-session");
    expect(JSON.stringify(staffRow.rows[0].metadata)).not.toContain("staff-raw-session");
    expect(staffRow.rows[0].metadata.table).toBe("4");

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'jeddah.staff@nac.test', false)");
    const jeddahSeesKhobar = await admin.query(
      "select count(*)::int as n from public.menu_events where item_name_en = 'Olives'",
    );
    expect(jeddahSeesKhobar.rows[0].n).toBe(0);
    await admin.query("reset role");

    const openInsert = await admin.query(`
      select count(*)::int as n
      from pg_policies
      where schemaname = 'public'
        and tablename = 'review_events'
        and (qual = 'true' or with_check = 'true')
    `);
    expect(openInsert.rows[0].n).toBe(0);
    const reviewTrigger = await admin.query(`
      select 1
      from pg_trigger
      where tgname = 'review_events_guest_row'
        and tgrelid = 'public.review_events'::regclass
        and not tgisinternal
    `);
    expect(reviewTrigger.rowCount).toBe(1);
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

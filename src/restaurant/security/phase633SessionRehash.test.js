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

test("phase633 rehashes a 64-hex session id and drops it from feed metadata", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const database = "nac_accept_phase633";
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
      "scripts/local-restaurant/phase633-session-id-rehash.sql",
    ]) {
      await admin.query(fs.readFileSync(path.resolve(file), "utf8"));
    }
    await admin.query(`
      insert into public.menu_staff_scope (email, branch_id, role)
      values ('khobar.staff@nac.test', 'khobar', 'manager')
    `);
    const submitted = "a".repeat(64);
    await admin.query(
      `insert into public.menu_events (event_type, branch_id, session_id, metadata)
       values ('qr_session_start', 'khobar', $1, '{"session_id":"raw-token","table":"12"}')`,
      [submitted],
    );
    const stored = await admin.query(
      "select session_id from public.menu_events where metadata->>'table' = '12'",
    );
    expect(stored.rows[0].session_id).not.toBe(submitted);
    expect(stored.rows[0].session_id).toBe(sessionHash("khobar", submitted));

    await admin.query("set role authenticated");
    await admin.query("select set_config('request.jwt.claim.email', 'khobar.staff@nac.test', false)");
    const feed = await admin.query("select public.get_session_analytics_feed(null, 0, 45) as body");
    const row = feed.rows[0].body.find((item) => item.metadata?.table === "12");
    expect(row.metadata.table).toBe("12");
    expect(row.metadata.session_id).toBeUndefined();
    expect(JSON.stringify(row.metadata)).not.toContain("raw-token");
  } finally {
    await admin.end().catch(() => {});
    const closer = new pg.Client({ ...config, database: "postgres" });
    await closer.connect();
    await closer.query(`drop database if exists ${database} with (force)`);
    await closer.end();
  }
}, 60000);

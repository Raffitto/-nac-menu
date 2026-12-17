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

test("audit writes require the signed-in actor and branch, and a guessed hash revokes nothing", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const api = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "nac_restaurant_api",
    password: env.LOCAL_API_ROLE_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await api.connect();
  try {
    await api.query("begin");
    async function rejected(pattern) {
      await api.query("savepoint probe");
      await expect(api.query("select public.restaurant_audit('khobar', 'forged', 'x', '{}')")).rejects.toThrow(pattern);
      await api.query("rollback to savepoint probe");
    }
    await rejected(/sign_in_required/);
    await api.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
    await api.query("select set_config('nac.branch', 'riyadh', true)");
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await rejected(/branch_forbidden/);
    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'other-tenant', true)");
    await rejected(/tenant_forbidden/);
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await api.query("select public.restaurant_audit('khobar', 'attribution_probe', 'milestone-9', '{}')");
    const revoked = await api.query("select public.restaurant_revoke_dev_session('00') as revoked");
    expect(revoked.rows[0].revoked).toBe(false);
    const wrong = "a".repeat(64);
    const missed = await api.query("select public.restaurant_revoke_dev_session($1) as revoked", [wrong]);
    expect(missed.rows[0].revoked).toBe(false);
    await api.query("rollback");
  } finally {
    await api.query("rollback").catch(() => {});
    await api.end();
  }
});

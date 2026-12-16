import { createHash, randomBytes } from "node:crypto";
import { readFileSync as readFile } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { restaurantPoolConfig } from "../../scripts/local-restaurant/databaseTls.mjs";
import { pinLookup, SERVICE_SESSION_MS } from "../../src/restaurant/security/servicePin.js";
import { PRODUCTION_PROJECT_REF, assertIsolatedRestaurantDatabaseUrl } from "../../src/restaurant/security/stagingTarget.js";
import { pinPadHostAllowed } from "../../src/restaurant/stagingMode.js";

let pool;

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "");
}

function certificate() {
  const inline = setting("RESTAURANT_DATABASE_CA");
  if (inline) return inline;
  const path = join(dirname(fileURLToPath(import.meta.url)), "supabase-root-2021.pem");
  try {
    return readFile(path, "utf8");
  } catch {
    return "";
  }
}

function databasePool() {
  if (pool) return pool;
  const databaseUrl = setting("RESTAURANT_DATABASE_URL");
  if (databaseUrl.toLowerCase().includes(PRODUCTION_PROJECT_REF)) {
    const error = new Error("production_database");
    error.reason = "production_database";
    throw error;
  }
  const isolated = assertIsolatedRestaurantDatabaseUrl(databaseUrl, setting("RESTAURANT_PROJECT_REF"));
  if (!isolated.ok) {
    const error = new Error(isolated.reason);
    error.reason = isolated.reason;
    throw error;
  }
  process.env.RESTAURANT_DATABASE_CA = certificate();
  const built = restaurantPoolConfig(databaseUrl, process.env);
  pool = new pg.Pool({ ...built.config, max: 1 });
  return pool;
}

function json(status, body) {
  return Response.json(body, { status, headers: { "cache-control": "no-store", "x-nac-pin-pad": "syd" } });
}

export default async (req) => {
  const url = new URL(req.url);
  if (url.pathname !== "/api/restaurant/service/pin/pad" || req.method !== "POST") {
    return json(404, { ok: false, reason: "not_found" });
  }
  const host = String(req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
  if (!pinPadHostAllowed(host.split(":")[0])) return json(403, { ok: false, reason: "pin_login_unavailable" });
  let body = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  let lookup = "";
  try {
    lookup = pinLookup(body.pin);
  } catch {
    return json(401, { ok: false, reason: "pin_rejected" });
  }
  const deviceHash = createHash("sha256").update(String(body.deviceSecret || "")).digest("hex");
  const deviceKey = `device:${deviceHash.slice(0, 16)}`;
  const token = randomBytes(24).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + SERVICE_SESSION_MS).toISOString();
  try {
    const opened = (await databasePool().query(
      "select public.restaurant_accept_pin_pad($1, $2, $3, $4::timestamptz, $5) as session",
      [deviceHash, lookup, tokenHash, expiresAt, deviceKey],
    )).rows[0]?.session;
    if (!opened?.ok) return json(401, { ok: false, reason: opened?.reason || "pin_rejected" });
    return json(200, {
      ok: true,
      token,
      audience: "service",
      role: opened.role,
      branchId: opened.branchId,
      employeeId: opened.employeeId,
      mfaVerified: false,
      expiresAt: opened.expiresAt,
    });
  } catch (error) {
    const reason = error?.reason || "service_unavailable";
    return json(reason === "production_database" ? 503 : 503, { ok: false, reason });
  }
};

export const config = {
  path: "/api/restaurant/service/pin/pad",
  region: "syd",
  memory: 1024,
  includedFiles: ["netlify/functions/supabase-root-2021.pem"],
};

import { createHash, randomBytes } from "node:crypto";
import { pinLookup, SERVICE_SESSION_MS } from "../../src/restaurant/security/servicePin.js";
import { issueServiceToken } from "../../src/restaurant/security/serviceGrant.js";
import { PRODUCTION_PROJECT_REF } from "../../src/restaurant/security/stagingTarget.js";
import { pinPadHostAllowed } from "../../src/restaurant/stagingMode.js";

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "");
}

function json(status, body) {
  return Response.json(body, { status, headers: { "cache-control": "no-store", "x-nac-pin-pad": "syd" } });
}

function stagingApi() {
  const url = setting("RESTAURANT_STAGING_SUPABASE_URL");
  const key = setting("RESTAURANT_STAGING_SUPABASE_ANON_KEY");
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (!url || !key || host !== "tilzbcxvaehcgygqdzkx.supabase.co" || host.includes(PRODUCTION_PROJECT_REF)) {
    const error = new Error(!url ? "staging_url_missing" : !key ? "staging_key_missing" : "staging_host_rejected");
    error.reason = error.message;
    throw error;
  }
  return { url: url.replace(/\/$/, ""), key };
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
    const api = stagingApi();
    const response = await fetch(`${api.url}/rest/v1/rpc/restaurant_accept_pin_pad`, {
      method: "POST",
      headers: {
        apikey: api.key,
        authorization: `Bearer ${api.key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_device_hash: deviceHash,
        p_lookup: lookup,
        p_token_hash: tokenHash,
        p_expires: expiresAt,
        p_device_key: deviceKey,
      }),
    });
    const opened = await response.json().catch(() => null);
    if (!response.ok || !opened?.ok) {
      return json(401, { ok: false, reason: opened?.reason || "pin_rejected" });
    }
    const presented = issueServiceToken({
      employeeId: opened.employeeId,
      role: opened.role,
      branchId: opened.branchId,
      tenantId: opened.tenantId || null,
    }, token, {
      RESTAURANT_DATABASE_URL: setting("RESTAURANT_DATABASE_URL"),
      RESTAURANT_SERVICE_GRANT_SECRET: setting("RESTAURANT_SERVICE_GRANT_SECRET"),
    });
    return json(200, {
      ok: true,
      token: presented,
      audience: "service",
      role: opened.role,
      branchId: opened.branchId,
      employeeId: opened.employeeId,
      mfaVerified: false,
      expiresAt: opened.expiresAt,
    });
  } catch (error) {
    return json(503, { ok: false, reason: error?.reason || "service_unavailable" });
  }
};

export const config = {
  path: "/api/restaurant/service/pin/pad",
  region: "syd",
  memory: 1024,
};

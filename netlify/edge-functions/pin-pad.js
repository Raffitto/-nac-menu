const PRODUCTION_HOSTS = new Set([
  "nac-os.netlify.app",
  "nacos.netlify.app",
  "nacmenu.netlify.app",
  "nac-khobar-reviews.netlify.app",
]);

function hostAllowed(hostname) {
  const host = String(hostname || "").trim().toLowerCase().split(":")[0];
  if (!host || PRODUCTION_HOSTS.has(host)) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  return host.endsWith("--nac-os.netlify.app") || host === "nac-os-staging.netlify.app" || host.endsWith("--nac-os-staging.netlify.app");
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-nac-pin-pad": "edge" },
  });
}

async function lookup(pin) {
  if (!/^\d{4,5}$/.test(String(pin || ""))) throw new Error("pin_invalid");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("nac-khobar-staging-pin-lookup-v1"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(pin)));
  return [...new Uint8Array(sig)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function encode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return encodeBytes(new Uint8Array(signed));
}

async function grantSecret() {
  const dedicated = Netlify.env.get("RESTAURANT_SERVICE_GRANT_SECRET") || "";
  if (dedicated) return dedicated;
  const url = Netlify.env.get("RESTAURANT_DATABASE_URL") || "";
  if (!url) return "";
  return hmac("nac-service-grant-v1", url);
}

async function serviceGrant(opened, opaque) {
  const secret = await grantSecret();
  if (!secret || !opened?.employeeId || !opened?.role || !opened?.branchId) return opaque;
  const issued = Math.floor(Date.now() / 1000);
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT", kid: "service-1" }));
  const payload = encode(JSON.stringify({
    iss: "nac-service-pin",
    aud: "service",
    sub: opened.employeeId,
    role: opened.role,
    branch: opened.branchId,
    tenant: opened.tenantId || "",
    iat: issued,
    exp: issued + 12 * 60 * 60,
  }));
  const data = `${header}.${payload}`;
  return `${data}.${await hmac(secret, data)}`;
}

export default async (request) => {
  const url = new URL(request.url);
  const bind = url.pathname === "/api/restaurant/service/pin/bind";
  const pad = url.pathname === "/api/restaurant/service/pin/pad";
  if ((!bind && !pad) || request.method !== "POST") {
    return json(404, { ok: false, reason: "not_found" });
  }
  const host = request.headers.get("x-forwarded-host") || url.host;
  if (!hostAllowed(host)) return json(403, { ok: false, reason: "pin_login_unavailable" });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  let pinLookup = "";
  try {
    pinLookup = await lookup(bind ? (body.managerPin || body.pin) : body.pin);
  } catch {
    return json(401, { ok: false, reason: bind ? "manager_pin_required" : "pin_rejected" });
  }
  const apiUrl = Netlify.env.get("RESTAURANT_STAGING_SUPABASE_URL") || "";
  const apiKey = Netlify.env.get("RESTAURANT_STAGING_SUPABASE_ANON_KEY") || "";
  let apiHost = "";
  try {
    apiHost = new URL(apiUrl).hostname;
  } catch {
    apiHost = "";
  }
  if (!apiUrl || !apiKey || apiHost !== "tilzbcxvaehcgygqdzkx.supabase.co") {
    return json(503, { ok: false, reason: !apiUrl ? "staging_url_missing" : !apiKey ? "staging_key_missing" : "staging_host_rejected" });
  }
  if (bind) {
    const secret = randomToken();
    const response = await fetch(`${apiUrl.replace(/\/$/, "")}/rest/v1/rpc/restaurant_bind_manager_device`, {
      method: "POST",
      headers: { apikey: apiKey, authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_lookup: pinLookup,
        p_attempt: `bind:${String(body.attemptKey || "device").slice(0, 24)}`,
        p_secret_hash: await sha256(secret),
        p_label: "Staging iPad",
      }),
    });
    const opened = await response.json().catch(() => null);
    if (!response.ok || !opened?.ok) return json(401, { ok: false, reason: opened?.reason || "manager_pin_required" });
    return json(200, { ok: true, deviceSecret: secret, branchId: opened.branchId || "khobar" });
  }
  const deviceHash = await sha256(String(body.deviceSecret || ""));
  const token = randomToken();
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/rest/v1/rpc/restaurant_accept_pin_pad`, {
    method: "POST",
    headers: { apikey: apiKey, authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      p_device_hash: deviceHash,
      p_lookup: pinLookup,
      p_token_hash: await sha256(token),
      p_expires: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
      p_device_key: `device:${deviceHash.slice(0, 16)}`,
    }),
  });
  const opened = await response.json().catch(() => null);
  if (!response.ok || !opened?.ok) return json(401, { ok: false, reason: opened?.reason || "pin_rejected" });
  const presented = await serviceGrant(opened, token);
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
};

export const config = { path: ["/api/restaurant/service/pin/pad", "/api/restaurant/service/pin/bind"] };

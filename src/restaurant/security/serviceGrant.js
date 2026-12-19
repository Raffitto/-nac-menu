import { createHmac, timingSafeEqual } from "node:crypto";

export const SERVICE_GRANT_ISSUER = "nac-service-pin";
export const SERVICE_GRANT_AUDIENCE = "service";

/** Server-only key. The database URL never leaves the function. */
export function serviceGrantSecret(env = process.env) {
  const dedicated = String(env.RESTAURANT_SERVICE_GRANT_SECRET || "");
  if (dedicated) return dedicated;
  const url = String(env.RESTAURANT_DATABASE_URL || "");
  if (!url) return "";
  return createHmac("sha256", "nac-service-grant-v1").update(url).digest("base64url");
}

function encode(value) {
  return Buffer.from(value).toString("base64url");
}

function decode(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

export function signServiceGrant({
  employeeId,
  role,
  branchId,
  tenantId = "",
  secret,
  ttlSeconds = 12 * 60 * 60,
  now = Date.now(),
} = {}) {
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT", kid: "service-1" }));
  const issued = Math.floor(now / 1000);
  const payload = encode(JSON.stringify({
    iss: SERVICE_GRANT_ISSUER,
    aud: SERVICE_GRANT_AUDIENCE,
    sub: employeeId,
    role,
    branch: branchId,
    tenant: tenantId || "",
    iat: issued,
    exp: issued + ttlSeconds,
  }));
  const data = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

export function serviceGrantIssuer(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  try {
    return decode(parts[1])?.iss === SERVICE_GRANT_ISSUER;
  } catch {
    return false;
  }
}

export function verifyServiceGrant(token, { secret, now = Date.now() } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  if (!secret) return { ok: false, reason: "grant_secret_missing" };
  let header;
  let payload;
  try {
    header = decode(parts[0]);
    payload = decode(parts[1]);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (header.alg !== "HS256" || payload.iss !== SERVICE_GRANT_ISSUER || payload.aud !== SERVICE_GRANT_AUDIENCE) {
    return { ok: false, reason: "grant_rejected" };
  }
  const data = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(data).digest("base64url");
  const left = Buffer.from(expected);
  const right = Buffer.from(parts[2]);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return { ok: false, reason: "signature_rejected" };
  if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= now) return { ok: false, reason: "expired" };
  if (!payload.sub || !payload.role || !payload.branch) return { ok: false, reason: "identity_missing" };
  return {
    ok: true,
    employeeId: String(payload.sub),
    role: String(payload.role),
    branchId: String(payload.branch),
    tenantId: payload.tenant ? String(payload.tenant) : null,
  };
}

export function issueServiceToken(claims, opaque, env = process.env) {
  const secret = serviceGrantSecret(env);
  if (!secret || !claims?.employeeId || !claims?.role || !claims?.branchId) return opaque;
  return signServiceGrant({ ...claims, secret });
}

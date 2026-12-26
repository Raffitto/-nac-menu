import { createHmac, timingSafeEqual } from "node:crypto";

export const LOCAL_MANAGEMENT_ISSUER = "nac-local-auth";
export const MANAGEMENT_AUDIENCE = "authenticated";

function encode(value) {
  return Buffer.from(value).toString("base64url");
}

function decode(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

export function signManagementJwt({
  email,
  subject = email,
  secret,
  kid = "local-1",
  issuer = LOCAL_MANAGEMENT_ISSUER,
  audience = MANAGEMENT_AUDIENCE,
  ttlSeconds = 900,
  now = Date.now(),
  aal = "aal1",
} = {}) {
  const header = encode(JSON.stringify(kid ? { alg: "HS256", typ: "JWT", kid } : { alg: "HS256", typ: "JWT" }));
  const issued = Math.floor(now / 1000);
  const payload = encode(JSON.stringify({
    sub: subject,
    email,
    iss: issuer,
    aud: audience,
    iat: issued,
    exp: issued + ttlSeconds,
    aal,
  }));
  const data = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

export function verifyManagementJwt(token, { keys = [], issuer, audience = MANAGEMENT_AUDIENCE, now = Date.now() } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  let header;
  let payload;
  try {
    header = decode(parts[0]);
    payload = decode(parts[1]);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (header.alg !== "HS256") return { ok: false, reason: "algorithm_rejected" };
  if (!header.kid) return { ok: false, reason: "key_id_required" };
  const candidates = keys.filter((item) => item.kid === header.kid);
  if (!candidates.length) return { ok: false, reason: "unknown_key" };
  const data = `${parts[0]}.${parts[1]}`;
  const signed = candidates.some((item) => {
    const expected = createHmac("sha256", item.secret).update(data).digest("base64url");
    const left = Buffer.from(expected);
    const right = Buffer.from(parts[2]);
    return left.length === right.length && timingSafeEqual(left, right);
  });
  if (!signed) return { ok: false, reason: "signature_rejected" };
  if (payload.iss !== issuer) return { ok: false, reason: "issuer_rejected" };
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(audience)) return { ok: false, reason: "audience_rejected" };
  if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= now) return { ok: false, reason: "expired" };
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return { ok: false, reason: "identity_missing" };
  return {
    ok: true,
    email,
    subject: payload.sub || email,
    mfaVerified: payload.aal === "aal2",
  };
}

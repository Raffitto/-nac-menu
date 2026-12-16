import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SERVICE_ROLES = Object.freeze([
  "waiter",
  "runner",
  "reception",
  "kitchen",
  "bar",
  "chef",
  "barista",
  "cashier",
  "supervisor",
  "manager",
]);

export const PIN_ATTEMPT_LIMIT = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;
export const SERVICE_SESSION_MS = 12 * 60 * 60 * 1000;

const SCRYPT = Object.freeze({ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export const STAFF_PIN_LENGTH = 4;

export function assertSixDigitPin(pin) {
  const text = String(pin ?? "");
  if (!/^\d{6}$/.test(text)) throw new Error("pin_invalid");
  return text;
}

export function assertStaffPin(pin) {
  const text = String(pin ?? "");
  if (!new RegExp(`^\\d{${STAFF_PIN_LENGTH}}$`).test(text)) throw new Error("pin_invalid");
  return text;
}

const PIN_LOOKUP_KEY = "nac-khobar-staging-pin-lookup-v1";

export function pinLookup(pin) {
  return createHmac("sha256", PIN_LOOKUP_KEY).update(assertStaffPin(pin)).digest("hex");
}

function scryptPin(secret, salt = randomBytes(16)) {
  const saltBuffer = Buffer.isBuffer(salt) ? salt : Buffer.from(String(salt), "hex");
  const hash = scryptSync(secret, saltBuffer, 32, SCRYPT);
  return { hash: hash.toString("hex"), salt: saltBuffer.toString("hex") };
}

export function hashPin(pin, salt = randomBytes(16)) {
  return scryptPin(assertSixDigitPin(pin), salt);
}

export function hashStaffPin(pin, salt = randomBytes(16)) {
  return scryptPin(assertStaffPin(pin), salt);
}

export function pinMatches(pin, stored) {
  try {
    const text = String(pin ?? "");
    if (!/^\d{4}$/.test(text) && !/^\d{6}$/.test(text)) return false;
    const salt = Buffer.from(String(stored?.salt || ""), "hex");
    const expected = Buffer.from(String(stored?.hash || ""), "hex");
    if (salt.length < 16 || expected.length !== 32) return false;
    const actual = scryptSync(text, salt, 32, SCRYPT);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function nextPinFailure(record, now = Date.now()) {
  const lockedUntil = record?.lockedUntil ? new Date(record.lockedUntil).getTime() : 0;
  if (lockedUntil > now) return { locked: true, failedAttempts: record.failedAttempts || PIN_ATTEMPT_LIMIT, lockedUntil: new Date(lockedUntil).toISOString() };
  const failedAttempts = Number(record?.failedAttempts || 0) + 1;
  if (failedAttempts >= PIN_ATTEMPT_LIMIT) {
    return { locked: true, failedAttempts, lockedUntil: new Date(now + PIN_LOCK_MS).toISOString() };
  }
  return { locked: false, failedAttempts, lockedUntil: null };
}

export function serviceSessionAllowsManagement(session) {
  return session?.audience === "management" && session?.mfaVerified === true;
}

export function assertServiceRole(role) {
  if (!SERVICE_ROLES.includes(role)) throw new Error("role_forbidden");
  return role;
}

export function totpCode(secret, at = Date.now(), stepSeconds = 30) {
  const counter = Math.floor(at / 1000 / stepSeconds);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", Buffer.from(String(secret), "utf8")).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1000000).padStart(6, "0");
}

export function mfaMatches(code, secret, at = Date.now()) {
  const presented = String(code ?? "");
  if (!/^\d{6}$/.test(presented)) return false;
  return [-1, 0, 1].some((step) => {
    const expected = totpCode(secret, at + step * 30 * 1000);
    const left = Buffer.from(presented);
    const right = Buffer.from(expected);
    return left.length === right.length && timingSafeEqual(left, right);
  });
}

export function managementLoginDecision({ passwordAccepted, mfaCode, mfaSecret, at }) {
  if (passwordAccepted !== true) return { ok: false, reason: "sign_in_failed" };
  if (!mfaSecret) return { ok: false, reason: "mfa_not_enrolled" };
  if (!mfaMatches(mfaCode, mfaSecret, at)) return { ok: false, reason: "mfa_failed" };
  return { ok: true, audience: "management", mfaVerified: true };
}

export function auditAuthEvent({ event, employeeId, branchId }) {
  return {
    event: String(event || "auth"),
    employeeId: employeeId ? String(employeeId) : null,
    branchId: branchId ? String(branchId) : null,
  };
}

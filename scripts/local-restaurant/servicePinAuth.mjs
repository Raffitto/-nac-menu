import { createHash, randomBytes } from "node:crypto";
import { issueServiceToken } from "../../src/restaurant/security/serviceGrant.js";
import { grantRoleForService } from "../../src/restaurant/security/servicePermissions.js";
import {
  auditAuthEvent,
  hashPin,
  hashStaffPin,
  managementLoginDecision,
  pinLookup,
  pinMatches,
  SERVICE_SESSION_MS,
  assertServiceRole,
  assertStaffPin,
  serviceSessionAllowsManagement,
} from "../../src/restaurant/security/servicePin.js";

const DEVICE_ATTEMPT_LIMIT = 5;
const DEVICE_LOCK_MS = 15 * 60 * 1000;

function hashSecret(value) {
  return createHash("sha256").update(String(value || "")).digest("hex");
}

export async function registerServiceDevice(query, { branchId, label }) {
  const secret = randomBytes(24).toString("hex");
  await query(
    `insert into restaurant_service_devices (branch_id, label, secret_hash, tenant_id)
     values ($1, $2, $3, (select tenant_id from restaurant_branch_tenants where branch_id = $1))`,
    [branchId, String(label || "service device").slice(0, 80), hashSecret(secret)],
  );
  return { ok: true, deviceSecret: secret };
}

export async function enrollServicePin(query, { employeeId, branchId, role, pin }) {
  assertServiceRole(role);
  const grantRole = grantRoleForService(role);
  if (!grantRole) throw new Error("role_forbidden");
  const existing = (await query(
    "select revoked_at from restaurant_service_pins where employee_id = $1 and branch_id = $2",
    [employeeId, branchId],
  )).rows[0];
  if (existing?.revoked_at) throw new Error("pin_revoked");
  const stored = hashPin(pin);
  await query(
    `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, tenant_id)
     values ($1, $2, $3, $4, $5, (select tenant_id from restaurant_branch_tenants where branch_id = $2))
     on conflict (employee_id) do update
       set pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt, tenant_id = excluded.tenant_id,
           failed_attempts = 0, locked_until = null
       where restaurant_service_pins.revoked_at is null`,
    [employeeId, branchId, role, stored.hash, stored.salt],
  );
  return { ok: true, audit: auditAuthEvent({ event: "pin_enrolled", employeeId, branchId }) };
}

export async function loginWithServicePin(query, { employeeId, pin, branchId, deviceSecret, now = new Date() }) {
  const device = (await query(
    "select branch_id from restaurant_lookup_service_device($1)",
    [hashSecret(deviceSecret)],
  )).rows[0];
  if (!device || device.branch_id !== branchId) return { ok: false, reason: "device_forbidden" };
  const row = (await query(
    `select employee_id, branch_id, role, pin_hash, pin_salt, failed_attempts, locked_until, revoked_at, tenant_id
     from restaurant_service_pins where employee_id = $1 and branch_id = $2`,
    [employeeId, branchId],
  )).rows[0];
  if (!row || row.revoked_at) return { ok: false, reason: "pin_rejected", audit: auditAuthEvent({ event: "pin_rejected", employeeId, branchId }) };
  if (row.locked_until && new Date(row.locked_until).getTime() > now.getTime()) {
    return { ok: false, reason: "pin_locked", audit: auditAuthEvent({ event: "pin_locked", employeeId, branchId }) };
  }
  if (!pinMatches(pin, { hash: row.pin_hash, salt: row.pin_salt })) {
    const failure = (await query(
      "select failed_attempts, locked_until, locked from restaurant_record_pin_failure($1, $2, $3)",
      [employeeId, branchId, now.toISOString()],
    )).rows[0];
    const locked = failure?.locked === true;
    return {
      ok: false,
      reason: locked ? "pin_locked" : "pin_rejected",
      audit: auditAuthEvent({ event: locked ? "pin_locked" : "pin_rejected", employeeId, branchId }),
    };
  }
  await query(
    "update restaurant_service_pins set failed_attempts = 0, locked_until = null where employee_id = $1",
    [employeeId],
  );
  const token = issueServiceToken({
    employeeId,
    role: row.role,
    branchId,
    tenantId: row.tenant_id || null,
  }, randomBytes(24).toString("hex"));
  const expiresAt = new Date(now.getTime() + SERVICE_SESSION_MS).toISOString();
  await query(
    `insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at, tenant_id)
     values ($1, $2, $3, $4, 'service', false, $5, $6)`,
    [hashSecret(token), employeeId, branchId, row.role, expiresAt, row.tenant_id || null],
  );
  return {
    ok: true,
    token,
    audience: "service",
    role: row.role,
    branchId,
    employeeId,
    mfaVerified: false,
    expiresAt,
    audit: auditAuthEvent({ event: "pin_accepted", employeeId, branchId }),
  };
}

export async function revokeServiceSession(query, token) {
  const updated = await query(
    "select employee_id, branch_id from restaurant_revoke_service_session($1)",
    [hashSecret(token)],
  );
  if (!updated.rowCount) return { ok: false, reason: "session_not_active" };
  return { ok: true, audit: auditAuthEvent({ event: "session_revoked", employeeId: updated.rows[0].employee_id, branchId: updated.rows[0].branch_id }) };
}

export function managementGate(session) {
  if (serviceSessionAllowsManagement(session)) return { ok: true };
  return { ok: false, reason: "management_session_required" };
}

function deviceAuditKey(deviceSecret) {
  return `device:${hashSecret(deviceSecret).slice(0, 16)}`;
}

async function deviceRow(query, deviceSecret) {
  return (await query(
    "select branch_id from restaurant_lookup_service_device($1)",
    [hashSecret(deviceSecret)],
  )).rows[0] || null;
}

async function recentDeviceFailures(query, branchId, deviceSecret, now) {
  const since = new Date(now.getTime() - DEVICE_LOCK_MS).toISOString();
  const count = (await query(
    `select count(*)::int as attempts from restaurant_auth_audit
     where branch_id = $1 and employee_id = $2 and event = 'pin_rejected' and created_at > $3::timestamptz`,
    [branchId, deviceAuditKey(deviceSecret), since],
  )).rows[0];
  return Number(count?.attempts || 0);
}

async function withLookupSavepoint(query, run) {
  let marked = false;
  try {
    await query("savepoint staff_pin_lookup");
    marked = true;
  } catch {
    marked = false;
  }
  try {
    const result = await run();
    if (marked) await query("release savepoint staff_pin_lookup");
    return result;
  } catch (error) {
    if (marked) await query("rollback to savepoint staff_pin_lookup");
    throw error;
  }
}

async function staffOnBranch(query, branchId) {
  const base = "employee_id, branch_id, role, pin_hash, pin_salt, failed_attempts, locked_until, revoked_at, tenant_id";
  try {
    return await withLookupSavepoint(query, async () => (await query(
      `select ${base}, pin_lookup from restaurant_service_pins where branch_id = $1 and revoked_at is null`,
      [branchId],
    )).rows);
  } catch (error) {
    if (error?.code !== "42703") throw error;
    return (await query(
      `select ${base} from restaurant_service_pins where branch_id = $1 and revoked_at is null`,
      [branchId],
    )).rows;
  }
}

function matchingStaff(rows, pin) {
  return rows.filter((row) => pinMatches(pin, { hash: row.pin_hash, salt: row.pin_salt }));
}

async function staffForPin(query, branchId, pin) {
  let lookup = null;
  try {
    lookup = pinLookup(pin);
  } catch {
    return [];
  }
  let indexed = null;
  try {
    indexed = await withLookupSavepoint(query, async () => (await query(
      `select employee_id, branch_id, role, pin_hash, pin_salt, pin_lookup, failed_attempts, locked_until, revoked_at, tenant_id
       from restaurant_service_pins where branch_id = $1 and pin_lookup = $2 and revoked_at is null`,
      [branchId, lookup],
    )).rows);
  } catch (error) {
    if (error?.code !== "42703" && !String(error?.message || "").includes("unexpected sql")) throw error;
  }
  if (indexed?.length) return matchingStaff(indexed, pin);
  const staff = await staffOnBranch(query, branchId);
  const pending = indexed ? staff.filter((row) => !row.pin_lookup) : staff;
  return matchingStaff(pending, pin);
}

async function rejectDevicePin(query, branchId, deviceSecret, attempts) {
  const key = deviceAuditKey(deviceSecret);
  await query(
    "insert into restaurant_auth_audit (branch_id, employee_id, event) values ($1, $2, 'pin_rejected')",
    [branchId, key],
  );
  const locked = attempts + 1 >= DEVICE_ATTEMPT_LIMIT;
  return {
    ok: false,
    reason: locked ? "pin_locked" : "pin_rejected",
  };
}

async function openStaffSession(query, row, branchId, now) {
  await query(
    "update restaurant_service_pins set failed_attempts = 0, locked_until = null where employee_id = $1",
    [row.employee_id],
  );
  const token = issueServiceToken({
    employeeId: row.employee_id,
    role: row.role,
    branchId,
    tenantId: row.tenant_id || null,
  }, randomBytes(24).toString("hex"));
  const expiresAt = new Date(now.getTime() + SERVICE_SESSION_MS).toISOString();
  await query(
    `insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at, tenant_id)
     values ($1, $2, $3, $4, 'service', false, $5, $6)`,
    [hashSecret(token), row.employee_id, branchId, row.role, expiresAt, row.tenant_id || null],
  );
  return {
    ok: true,
    token,
    audience: "service",
    role: row.role,
    branchId,
    employeeId: row.employee_id,
    mfaVerified: false,
    expiresAt,
    audit: auditAuthEvent({ event: "pin_accepted", employeeId: row.employee_id, branchId }),
  };
}

export async function enrollStaffPin(query, { employeeId, branchId, role, pin }) {
  assertStaffPin(pin);
  assertServiceRole(role);
  const grantRole = grantRoleForService(role);
  if (!grantRole) throw new Error("role_forbidden");
  const staff = await staffOnBranch(query, branchId);
  if (staff.some((row) => row.employee_id !== employeeId && pinMatches(pin, { hash: row.pin_hash, salt: row.pin_salt }))) {
    throw new Error("pin_in_use");
  }
  const existing = staff.find((row) => row.employee_id === employeeId);
  if (existing?.revoked_at) throw new Error("pin_revoked");
  const stored = hashStaffPin(pin);
  const lookup = pinLookup(pin);
  try {
    await withLookupSavepoint(query, () => query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, pin_lookup, tenant_id)
       values ($1, $2, $3, $4, $5, $6, (select tenant_id from restaurant_branch_tenants where branch_id = $2))
       on conflict (employee_id) do update
         set role = excluded.role, pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt,
             pin_lookup = excluded.pin_lookup, tenant_id = excluded.tenant_id,
             failed_attempts = 0, locked_until = null
         where restaurant_service_pins.revoked_at is null`,
      [employeeId, branchId, role, stored.hash, stored.salt, lookup],
    ));
  } catch (error) {
    if (error?.code !== "42703") throw error;
    await query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, tenant_id)
       values ($1, $2, $3, $4, $5, (select tenant_id from restaurant_branch_tenants where branch_id = $2))
       on conflict (employee_id) do update
         set role = excluded.role, pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt,
             tenant_id = excluded.tenant_id, failed_attempts = 0, locked_until = null
         where restaurant_service_pins.revoked_at is null`,
      [employeeId, branchId, role, stored.hash, stored.salt],
    );
  }
  try {
    await query("savepoint service_grant");
    await query(
      "select public.restaurant_ensure_service_grant($1, $2, $3)",
      [employeeId, branchId, grantRole],
    );
    await query("release savepoint service_grant");
  } catch (error) {
    try { await query("rollback to savepoint service_grant"); } catch { /* The grant denial already aborted only this savepoint. */ }
    const message = String(error?.message || "");
    if (error?.code !== "P0001" && error?.code !== "42501" && !/unexpected sql/.test(message)) throw error;
  }
  return { ok: true, audit: auditAuthEvent({ event: "pin_enrolled", employeeId, branchId }) };
}

export async function loginWithDevicePin(query, { pin, deviceSecret, now = new Date() }) {
  try {
    assertStaffPin(pin);
  } catch {
    return { ok: false, reason: "pin_rejected" };
  }
  const device = await deviceRow(query, deviceSecret);
  if (!device) return { ok: false, reason: "device_forbidden" };
  const attempts = await recentDeviceFailures(query, device.branch_id, deviceSecret, now);
  if (attempts >= DEVICE_ATTEMPT_LIMIT) {
    return {
      ok: false,
      reason: "pin_locked",
      audit: auditAuthEvent({ event: "pin_locked", employeeId: deviceAuditKey(deviceSecret), branchId: device.branch_id }),
    };
  }
  const matches = await staffForPin(query, device.branch_id, pin);
  if (matches.length !== 1) return rejectDevicePin(query, device.branch_id, deviceSecret, attempts);
  const row = matches[0];
  if (row.locked_until && new Date(row.locked_until).getTime() > now.getTime()) {
    return {
      ok: false,
      reason: "pin_locked",
      audit: auditAuthEvent({ event: "pin_locked", employeeId: row.employee_id, branchId: device.branch_id }),
    };
  }
  return openStaffSession(query, row, device.branch_id, now);
}

export async function verifyManagerPin(query, { pin, deviceSecret, branchId, now = new Date() }) {
  try {
    assertStaffPin(pin);
  } catch {
    return { ok: false, reason: "manager_pin_required" };
  }
  const device = await deviceRow(query, deviceSecret);
  if (!device || device.branch_id !== branchId) return { ok: false, reason: "device_forbidden" };
  const attempts = await recentDeviceFailures(query, branchId, deviceSecret, now);
  if (attempts >= DEVICE_ATTEMPT_LIMIT) return { ok: false, reason: "pin_locked" };
  const matches = await staffForPin(query, branchId, pin);
  const manager = matches.length === 1 && (matches[0].role === "manager" || matches[0].role === "administrator") ? matches[0] : null;
  if (!manager || (manager.locked_until && new Date(manager.locked_until).getTime() > now.getTime())) {
    const rejected = await rejectDevicePin(query, branchId, deviceSecret, attempts);
    return { ...rejected, reason: rejected.reason === "pin_locked" ? "pin_locked" : "manager_pin_required" };
  }
  return { ok: true, role: manager.role, employeeId: manager.employee_id };
}

export async function syncServiceStaff(query, { deviceSecret }) {
  const device = await deviceRow(query, deviceSecret);
  if (!device) return { ok: false, reason: "device_forbidden" };
  const users = (await staffOnBranch(query, device.branch_id))
    .map((row) => ({ employeeId: row.employee_id, role: row.role }))
    .sort((a, b) => a.role.localeCompare(b.role) || a.employeeId.localeCompare(b.employeeId));
  return { ok: true, branchId: device.branch_id, users };
}

export async function bindDeviceWithManagerPin(query, { pin, attemptKey, branchId = "khobar", label = "Staging iPad", now = new Date() }) {
  let lookupPin;
  try {
    lookupPin = assertStaffPin(pin);
  } catch {
    return { ok: false, reason: "manager_pin_required" };
  }
  const key = `bind:${hashSecret(attemptKey || "device").slice(0, 16)}`;
  const since = new Date(now.getTime() - DEVICE_LOCK_MS).toISOString();
  const attempts = Number((await query(
    `select count(*)::int as attempts from restaurant_auth_audit
     where branch_id = $1 and employee_id = $2 and event = 'pin_rejected' and created_at > $3::timestamptz`,
    [branchId, key, since],
  )).rows[0]?.attempts || 0);
  if (attempts >= DEVICE_ATTEMPT_LIMIT) return { ok: false, reason: "pin_locked" };
  const manager = (await staffForPin(query, branchId, lookupPin))
    .find((row) => row.role === "manager" || row.role === "administrator");
  if (!manager || (manager.locked_until && new Date(manager.locked_until).getTime() > now.getTime())) {
    await query(
      "insert into restaurant_auth_audit (branch_id, employee_id, event) values ($1, $2, 'pin_rejected')",
      [branchId, key],
    );
    return { ok: false, reason: attempts + 1 >= DEVICE_ATTEMPT_LIMIT ? "pin_locked" : "manager_pin_required" };
  }
  const device = await registerServiceDevice(query, { branchId, label });
  return { ...device, branchId };
}

export function decideManagementLogin(input) {
  const decision = managementLoginDecision(input);
  if (!decision.ok) return { ...decision, audit: auditAuthEvent({ event: decision.reason, employeeId: input.email, branchId: input.branchId }) };
  return { ...decision, audit: auditAuthEvent({ event: "management_accepted", employeeId: input.email, branchId: input.branchId }) };
}

import { createHash, randomBytes } from "node:crypto";
import { grantRoleForService } from "../../src/restaurant/security/servicePermissions.js";
import {
  auditAuthEvent,
  hashPin,
  managementLoginDecision,
  pinMatches,
  SERVICE_SESSION_MS,
  assertServiceRole,
  serviceSessionAllowsManagement,
} from "../../src/restaurant/security/servicePin.js";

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
  const token = randomBytes(24).toString("hex");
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

export function decideManagementLogin(input) {
  const decision = managementLoginDecision(input);
  if (!decision.ok) return { ...decision, audit: auditAuthEvent({ event: decision.reason, employeeId: input.email, branchId: input.branchId }) };
  return { ...decision, audit: auditAuthEvent({ event: "management_accepted", employeeId: input.email, branchId: input.branchId }) };
}

/**
 * Tenant contracts for a future commercial install.
 * Branch id is not a tenant id. Two customers can both have a branch named khobar.
 */

export function requireTenant(actor) {
  const tenantId = String(actor?.tenantId || "").trim();
  if (!tenantId) return { ok: false, reason: "tenant_required" };
  return { ok: true, tenantId };
}

export function authorizeTenantRecord(actor, record) {
  const actorTenant = requireTenant(actor);
  if (!actorTenant.ok) return actorTenant;
  const recordTenant = requireTenant(record);
  if (!recordTenant.ok) return recordTenant;
  if (actorTenant.tenantId !== recordTenant.tenantId) return { ok: false, reason: "tenant_forbidden" };
  if (actor?.branchId && record?.branchId && actor.branchId !== record.branchId && actor.groupScope !== true) {
    return { ok: false, reason: "branch_forbidden" };
  }
  return { ok: true, tenantId: actorTenant.tenantId };
}

export function tenantStorageKey(tenantId, branchId, name) {
  const tenant = requireTenant({ tenantId });
  if (!tenant.ok) throw new Error(tenant.reason);
  const branch = String(branchId || "").trim();
  const file = String(name || "").trim().replace(/^\/+/, "");
  if (!branch || !file || file.includes("..")) throw new Error("storage_key_invalid");
  return `${tenant.tenantId}/${branch}/${file}`;
}

export function tenantJob(actor, name, payload = {}) {
  const allowed = authorizeTenantRecord(actor, { tenantId: actor?.tenantId, branchId: payload.branchId || actor?.branchId });
  if (!allowed.ok) return allowed;
  return { ok: true, job: { name, tenantId: allowed.tenantId, branchId: payload.branchId || actor.branchId, payload } };
}

export function tenantRetrievalFilter(actor, requestedTenantId) {
  const allowed = authorizeTenantRecord(actor, { tenantId: requestedTenantId, branchId: actor?.branchId });
  if (!allowed.ok) return allowed;
  return { ok: true, filter: { tenantId: allowed.tenantId, branchId: actor?.branchId || null } };
}

export function tenantAuditEvent(actor, event) {
  const tenant = requireTenant(actor);
  if (!tenant.ok) return tenant;
  return {
    ok: true,
    event: {
      tenantId: tenant.tenantId,
      branchId: actor.branchId || null,
      name: String(event || "audit"),
    },
  };
}

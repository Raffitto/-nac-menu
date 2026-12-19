/**
 * Shared names for the two systems. These functions do not write either database.
 * A service PIN is not a management session.
 */

export const IDENTITY = Object.freeze({
  tenant: "tenant_id",
  restaurantGroup: "restaurant_group_id",
  branch: "branch_id",
  employee: "employee_id",
  guest: "guest_id",
  reservation: "reservation_id",
  diningSession: "session_id",
  order: "order_id",
  bill: "bill_id",
  payment: "payment_id",
  catalogueItem: "catalogue_item_id",
  foodicsType: "foodics_record_type",
  foodicsId: "foodics_native_id",
});

export const SERVICE_LIFECYCLE = Object.freeze([
  "reserved",
  "arrived",
  "seated",
  "ordered",
  "kitchen",
  "paid",
  "departed",
  "cleaning",
]);

export function managementSessionAllowed(session) {
  if (!session || session.audience === "service") return false;
  if (session.audience === "management") return session.mfaVerified === true;
  return session.audience === "development";
}

export function sameTenantAndBranch(actor, record) {
  if (!actor?.tenantId || !record?.tenantId) return { ok: false, reason: "tenant_required" };
  if (actor.tenantId !== record.tenantId) return { ok: false, reason: "tenant_forbidden" };
  if (actor.branchId && record.branchId && actor.branchId !== record.branchId) return { ok: false, reason: "branch_forbidden" };
  return { ok: true };
}

export function restaurantEvidence(event = {}) {
  const amountMinor = Number.isInteger(event.amountMinor) ? event.amountMinor : null;
  return {
    source: "restaurant_service",
    sourceId: event.sourceId || null,
    occurredAt: event.occurredAt || null,
    branchId: event.branchId || null,
    tenantId: event.tenantId || null,
    catalogueItemId: event.catalogueItemId || null,
    amountMinor,
    covers: Number.isInteger(event.covers) ? event.covers : null,
    simulated: event.testMode === true,
    recognizedRevenue: false,
    askNacReady: amountMinor != null && Boolean(event.occurredAt) && event.testMode !== true,
  };
}

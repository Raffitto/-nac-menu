/**
 * Local restaurant permission registry.
 * Grant roles are enforced by restaurant_can in Postgres.
 * Duties are enforced by the local API before it writes alerts, checklists, or tasks.
 * Hiding a button is not authorization.
 */

export const GRANT_ROLES = Object.freeze([
  "administrator",
  "manager",
  "host",
  "waiter",
  "kitchen",
  "cashier",
]);

export const GRANT_CAPABILITIES = Object.freeze({
  guest_contact: ["host", "manager", "administrator"],
  service_write: ["host", "waiter", "manager", "administrator"],
  kitchen_read: ["kitchen", "manager", "administrator"],
  bill_read: ["cashier", "manager", "administrator"],
  layout_write: ["manager", "administrator"],
});

export const DUTY_PERMISSIONS = Object.freeze({
  service_monitor: ["manager"],
  checklist_configure: ["manager"],
  checklist_complete: ["manager", "supervisor", "waiter", "chef", "barista", "cashier", "cleaner", "maintenance", "receptionist", "food_runner", "beverage_runner"],
  handover_write: ["manager", "supervisor", "receptionist", "cashier", "waiter", "chef"],
  turnover_release: ["manager"],
  financial_record: ["cashier", "manager"],
  guest_order: ["waiter", "manager"],
});

export function grantAllows(role, capability) {
  const allowed = GRANT_CAPABILITIES[capability];
  if (!allowed) return false;
  return allowed.includes(role);
}

export function dutyAllows(duties, permission) {
  const allowed = DUTY_PERMISSIONS[permission];
  if (!allowed) return false;
  return (duties || []).some((duty) => allowed.includes(duty));
}

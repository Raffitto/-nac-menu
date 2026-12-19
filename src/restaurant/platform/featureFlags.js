/**
 * Production defaults stay off until the owner approves a branch.
 * The local demo may store a branch override. A missing row means the production default.
 */

export const FEATURE_FLAGS = Object.freeze([
  { key: "reservations", label: "Restaurant reservations", productionDefault: false },
  { key: "staff_pos", label: "Staff POS", productionDefault: false },
  { key: "kitchen_display", label: "Kitchen display", productionDefault: false },
  { key: "cashier", label: "Cashier", productionDefault: false },
  { key: "staff_app", label: "Staff mobile application", productionDefault: false },
  { key: "internal_tasks", label: "Internal tasks", productionDefault: false },
  { key: "guest_qr_ordering", label: "Guest QR ordering", productionDefault: false },
  { key: "guest_self_seating", label: "Guest self-seating", productionDefault: false },
  { key: "guest_payments", label: "Guest payments", productionDefault: false },
  { key: "background_notifications", label: "Background notifications", productionDefault: false },
  { key: "service_monitoring", label: "Automatic service monitoring", productionDefault: false },
  { key: "automatic_cleaning", label: "Automatic cleaning", productionDefault: false },
  { key: "operational_checklists", label: "Operational checklists", productionDefault: false },
  { key: "manager_command", label: "Manager command center", productionDefault: false },
]);

export function flagEnabled(key, override) {
  const defined = FEATURE_FLAGS.find((flag) => flag.key === key);
  if (!defined) return false;
  if (override == null) return defined.productionDefault;
  return override === true;
}

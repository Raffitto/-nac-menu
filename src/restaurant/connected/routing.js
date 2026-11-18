/**
 * NAC OS 3.0 routing. Branch, duty, and section decide who is notified.
 * A hidden screen is not authorization. Callers must enforce the same rules.
 *
 * Later guest QR, identity checks, temporary holds, payment-confirmed sessions,
 * and automatic order routing can publish the same event shape. They are not
 * implemented here.
 */

export const FUTURE_GUEST_HOOKS = Object.freeze([
  "guest_qr_hold",
  "guest_identity",
  "payment_confirmed_session",
  "automatic_order_route",
]);

export const DUTIES = Object.freeze([
  "manager",
  "supervisor",
  "receptionist",
  "waiter",
  "food_runner",
  "beverage_runner",
  "chef",
  "barista",
  "cashier",
  "cleaner",
  "maintenance",
]);

export const DUTY_LABELS = Object.freeze({
  manager: "Manager",
  supervisor: "Supervisor",
  receptionist: "Receptionist",
  waiter: "Waiter",
  food_runner: "Food runner",
  beverage_runner: "Beverage runner",
  chef: "Chef",
  barista: "Barista",
  cashier: "Cashier",
  cleaner: "Cleaner",
  maintenance: "Maintenance",
});

export const EVENT_KINDS = Object.freeze([
  "guest_seated",
  "food_ready",
  "drinks_ready",
  "dessert_ready",
  "order_delayed",
  "bill_requested",
  "payment_completed",
  "table_vacated",
  "table_cleaning_requested",
  "table_ready",
  "manager_requested",
  "product_unavailable",
  "new_staff_task",
  "guest_order_placed",
  "guest_assistance",
  "service_escalation",
]);

const EVENT_DUTIES = Object.freeze({
  guest_seated: ["waiter", "receptionist"],
  food_ready: ["waiter", "food_runner"],
  drinks_ready: ["waiter", "beverage_runner", "barista"],
  dessert_ready: ["waiter", "food_runner"],
  order_delayed: ["waiter", "chef", "manager", "supervisor"],
  bill_requested: ["cashier", "waiter"],
  payment_completed: ["cashier", "receptionist", "manager"],
  table_vacated: ["receptionist", "cleaner", "manager"],
  table_cleaning_requested: ["cleaner"],
  table_ready: ["receptionist"],
  manager_requested: ["manager", "supervisor"],
  product_unavailable: ["waiter", "manager", "chef"],
  new_staff_task: [],
  guest_order_placed: ["chef", "barista", "waiter"],
  guest_assistance: ["waiter", "manager"],
  service_escalation: ["manager", "supervisor"],
});

const TASK_DUTY = Object.freeze({
  clean_table: "cleaner",
  clean_washroom: "cleaner",
  equipment: "maintenance",
  stock: "barista",
  collect_food: "food_runner",
  collect_drinks: "beverage_runner",
  manager_help: "manager",
});

export function taskDuty(kind) {
  return TASK_DUTY[kind] || null;
}

export function readyEventKind(station) {
  const value = String(station || "").toLowerCase();
  if (value.includes("dessert")) return "dessert_ready";
  if (value.includes("bar") || value.includes("beverage") || value.includes("coffee")) return "drinks_ready";
  return "food_ready";
}

function sameBranch(row, branchId) {
  return row && row.branchId === branchId;
}

function dutiesOf(person) {
  return Array.isArray(person.duties) ? person.duties : [];
}

export function audience({ staff = [], assignments = [], event }) {
  if (!event || !EVENT_KINDS.includes(event.kind) || !event.branchId) return [];
  const branchStaff = staff.filter((person) => sameBranch(person, event.branchId));
  if (event.duty) {
    const holders = branchStaff.filter((person) => dutiesOf(person).includes(event.duty));
    const tableAssignments = event.tableId
      ? assignments.filter((row) => sameBranch(row, event.branchId) && (row.tableIds || []).includes(event.tableId))
      : [];
    const primary = holders.filter((person) => tableAssignments.some((row) => row.email === person.email && row.kind === "primary"));
    const backup = holders.filter((person) => tableAssignments.some((row) => row.email === person.email && row.kind === "backup"));
    const pool = primary.length ? primary : (backup.length ? backup : holders);
    return pool.map((person) => ({ email: person.email, duty: event.duty }));
  }
  if (event.kind === "new_staff_task") {
    return branchStaff
      .filter((person) => person.email && person.email === event.assigneeEmail)
      .map((person) => ({ email: person.email, duty: dutiesOf(person)[0] || "waiter" }));
  }
  const wanted = EVENT_DUTIES[event.kind] || [];
  const tableAssignments = event.tableId
    ? assignments.filter((row) => sameBranch(row, event.branchId) && (row.tableIds || []).includes(event.tableId))
    : [];
  const chosen = [];
  const seen = new Set();
  wanted.forEach((duty) => {
    const holders = branchStaff.filter((person) => dutiesOf(person).includes(duty));
    const primary = holders.filter((person) => tableAssignments.some((row) => row.email === person.email && row.kind === "primary"));
    const backup = holders.filter((person) => tableAssignments.some((row) => row.email === person.email && row.kind === "backup"));
    const pool = primary.length ? primary : (backup.length ? backup : holders);
    pool.forEach((person) => {
      const key = `${person.email}:${duty}`;
      if (seen.has(key)) return;
      seen.add(key);
      chosen.push({ email: person.email, duty });
    });
  });
  return chosen;
}

const TASK_FLOW = Object.freeze({
  requested: ["assigned", "accepted", "cancelled", "escalated"],
  assigned: ["accepted", "cancelled", "escalated", "assigned"],
  accepted: ["in_progress", "cancelled", "escalated"],
  in_progress: ["completed", "escalated"],
  completed: [],
  cancelled: [],
});

export function canChangeTask({ actor, task, to }) {
  if (!actor || !task || actor.branchId !== task.branchId) return false;
  if (!TASK_FLOW[task.status]?.includes(to)) return false;
  const duties = new Set(dutiesOf(actor));
  const manages = duties.has("manager") || duties.has("supervisor");
  if (to === "escalated" || to === "assigned") return manages;
  if (to === "cancelled") {
    return manages || actor.email === task.requesterEmail || actor.email === task.assigneeEmail;
  }
  const duty = taskDuty(task.kind);
  const owns = actor.email === task.assigneeEmail || (duty && duties.has(duty) && !task.assigneeEmail);
  if (to === "accepted" || to === "in_progress" || to === "completed") return owns || manages;
  return false;
}

export function planSection({ name, tableIds = [], publishedTableIds = [], assignments = [] }) {
  const label = String(name || "").trim();
  if (!label) return { ok: false, reason: "section_name_required" };
  const unique = [...new Set(tableIds.filter(Boolean))];
  if (!unique.length) return { ok: false, reason: "section_needs_tables" };
  const published = new Set(publishedTableIds);
  if (unique.some((id) => !published.has(id))) return { ok: false, reason: "table_not_published" };
  const staff = [];
  for (const row of assignments) {
    if (!row?.email) return { ok: false, reason: "assignee_required" };
    if (row.kind !== "primary" && row.kind !== "backup") return { ok: false, reason: "assignment_kind_invalid" };
    staff.push({ email: String(row.email).toLowerCase(), kind: row.kind });
  }
  return { ok: true, name: label, tableIds: unique, assignments: staff };
}

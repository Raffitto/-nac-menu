/** Service PIN sessions may run the floor. They may not open management OS. */

export const MANAGEMENT_ACTIONS = Object.freeze([
  "setOwnerControls",
  "setRestaurantPilot",
  "resetDemo",
  "saveLayout",
]);

const PAYMENT_ACTIONS = Object.freeze([
  "recordSimulatedPayment",
  "recordRefund",
  "recordDrawer",
  "discountBill",
  "voidItem",
  "complimentaryItem",
  "finalizeBill",
  "approveDiscount",
  "openShift",
  "closeShift",
]);

const KITCHEN_ACTIONS = Object.freeze([
  "setKitchenStatus",
  "setItemStatus",
]);

const DELIVERY_ACTIONS = Object.freeze([
  "markServed",
]);

const RUNNER_HANDOFF_ACTIONS = Object.freeze([
  "confirmAffogatoHandoff",
]);

const FLOOR_ACTIONS = Object.freeze([
  "reserve",
  "seatParty",
  "openWalkIn",
  "markArrived",
  "assignTable",
  "markLeft",
  "transferTable",
  "combineTables",
]);

const ROLE_AREAS = Object.freeze({
  waiter: ["floor", "orders"],
  host: ["floor", "orders"],
  food_runner: ["floor", "orders"],
  runner: ["floor", "orders"],
  reception: ["floor", "orders"],
  kitchen: ["kitchen"],
  bar: ["bar"],
  chef: ["kitchen"],
  barista: ["bar"],
  cashier: ["payments", "orders"],
  supervisor: ["floor", "orders", "kitchen", "bar", "payments"],
  manager: ["floor", "orders", "kitchen", "bar", "payments"],
  administrator: ["floor", "orders", "kitchen", "bar", "payments"],
});

function areaFor(action) {
  if (MANAGEMENT_ACTIONS.includes(action)) return "management";
  if (PAYMENT_ACTIONS.includes(action)) return "payments";
  if (KITCHEN_ACTIONS.includes(action)) return "kitchen";
  if (FLOOR_ACTIONS.includes(action)) return "floor";
  return "orders";
}

const HOST_ONLY = new Set(["transferTable", "combineTables", "updateReservation", "cancelReservation"]);
const ROUTING_ACTIONS = new Set(["routeItem", "assignItemStation", "createStation", "updateStation"]);

export function serviceActionAllowed(role, action) {
  if (MANAGEMENT_ACTIONS.includes(action)) return false;
  if (ROUTING_ACTIONS.has(action)) return ["supervisor", "manager", "administrator"].includes(role);
  if (HOST_ONLY.has(action) && !["host", "reception", "supervisor", "manager", "administrator"].includes(role)) return false;
  if (RUNNER_HANDOFF_ACTIONS.includes(action)) {
    return ["runner", "food_runner", "supervisor", "manager", "administrator"].includes(role);
  }
  if (DELIVERY_ACTIONS.includes(action)) {
    return ["waiter", "runner", "food_runner", "kitchen", "bar", "chef", "barista", "supervisor", "manager", "administrator"].includes(role);
  }
  const areas = ROLE_AREAS[role];
  if (!areas) return false;
  const area = areaFor(action);
  if (area === "kitchen" || area === "bar") return areas.includes("kitchen") || areas.includes("bar");
  return areas.includes(area);
}

const GRANT_ROLE = Object.freeze({
  waiter: "waiter",
  runner: "food_runner",
  reception: "host",
  kitchen: "kitchen",
  bar: "barista",
  chef: "kitchen",
  barista: "barista",
  cashier: "cashier",
  supervisor: "supervisor",
  manager: "manager",
  administrator: "administrator",
});

export function grantRoleForService(role) {
  return GRANT_ROLE[role] || null;
}

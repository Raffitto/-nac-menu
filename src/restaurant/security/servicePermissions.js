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
  "markServed",
]);

const FLOOR_ACTIONS = Object.freeze([
  "reserve",
  "seatParty",
  "markArrived",
  "assignTable",
  "markLeft",
  "transferTable",
  "combineTables",
]);

const ROLE_AREAS = Object.freeze({
  waiter: ["floor", "orders"],
  runner: ["floor", "orders"],
  reception: ["floor", "orders"],
  kitchen: ["kitchen"],
  bar: ["bar"],
  chef: ["kitchen"],
  barista: ["bar"],
  cashier: ["payments", "orders"],
  supervisor: ["floor", "orders", "kitchen", "bar", "payments"],
  manager: ["floor", "orders", "kitchen", "bar", "payments"],
});

function areaFor(action) {
  if (MANAGEMENT_ACTIONS.includes(action)) return "management";
  if (PAYMENT_ACTIONS.includes(action)) return "payments";
  if (KITCHEN_ACTIONS.includes(action)) return "kitchen";
  if (FLOOR_ACTIONS.includes(action)) return "floor";
  return "orders";
}

export function serviceActionAllowed(role, action) {
  if (MANAGEMENT_ACTIONS.includes(action)) return false;
  const areas = ROLE_AREAS[role];
  if (!areas) return false;
  const area = areaFor(action);
  if (area === "kitchen" || area === "bar") return areas.includes("kitchen") || areas.includes("bar");
  return areas.includes(area);
}

export function serviceGrantEmail(role, branchId) {
  if (branchId !== "khobar") return null;
  const map = {
    waiter: "waiter.khobar@nac.test",
    runner: "waiter.khobar@nac.test",
    reception: "host.khobar@nac.test",
    kitchen: "kitchen.khobar@nac.test",
    chef: "kitchen.khobar@nac.test",
    bar: "kitchen.khobar@nac.test",
    barista: "kitchen.khobar@nac.test",
    cashier: "cashier.khobar@nac.test",
    supervisor: "manager.khobar@nac.test",
    manager: "manager.khobar@nac.test",
  };
  return map[role] || null;
}

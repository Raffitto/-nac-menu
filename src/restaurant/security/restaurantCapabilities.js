/** Branch-scoped restaurant capabilities. The role comes from a staff grant, not a token claim. */

export const RESTAURANT_CAPABILITIES = Object.freeze({
  host: Object.freeze(["reception"]),
  waiter: Object.freeze(["waiter"]),
  food_runner: Object.freeze(["waiter"]),
  kitchen: Object.freeze(["kitchen"]),
  barista: Object.freeze(["kitchen"]),
  beverage_runner: Object.freeze(["waiter"]),
  cashier: Object.freeze(["cashier"]),
  supervisor: Object.freeze(["reception", "waiter", "kitchen", "cashier"]),
  manager: Object.freeze(["reception", "waiter", "kitchen", "cashier", "supervisor"]),
  administrator: Object.freeze(["reception", "waiter", "kitchen", "cashier", "supervisor", "manager"]),
  cleaner: Object.freeze([]),
  maintenance: Object.freeze([]),
});

export function restaurantCapabilities(role) {
  return RESTAURANT_CAPABILITIES[role] || [];
}

export function restaurantCapabilityAllowed(role, capability) {
  return restaurantCapabilities(role).includes(capability);
}

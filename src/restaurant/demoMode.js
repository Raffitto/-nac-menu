/**
 * Local demonstration entry only.
 * Does not enable Restaurant Pilot Mode, guest ordering, or guest payments.
 * A production hostname never takes this path.
 */
export function isRestaurantLoopback(hostname) {
  const host = String(hostname || "").trim().replace(/^\[|\]$/g, "").split("%")[0].replace(/^::ffff:/, "");
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}

export function isRestaurantDemo(search, hostname) {
  if (!isRestaurantLoopback(hostname)) return false;
  return new URLSearchParams(String(search || "")).get("demo") === "1";
}

export function isRestaurantDemoDatabase(search, hostname) {
  const params = new URLSearchParams(String(search || ""));
  return isRestaurantDemo(search, hostname) && params.get("restaurant-db") === "1";
}

export function resolveRestaurantEntry({ search = "", hostname = "", restaurantPilot = false } = {}) {
  const params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const database = params.get("restaurant-db") === "1";
  const waiter = params.get("waiter-pos") === "1";
  const sim = params.get("restaurant-sim") === "1";
  const requested = params.get("demo") === "1" || database || waiter || sim;
  if (!requested) return { surface: "platform", reason: "platform", database: false };
  if (isRestaurantDemo(search, hostname)) {
    return { surface: "restaurant", reason: "local_demo", database: isRestaurantDemoDatabase(search, hostname) };
  }
  if (restaurantPilot === true && isRestaurantLoopback(hostname) && (database || waiter || sim)) {
    return { surface: "restaurant", reason: "pilot", database };
  }
  return { surface: "platform", reason: "restaurant_closed", database: false };
}

export function demoBannerPrefix() {
  return "DEMO MODE — NOT LIVE RESTAURANT OPERATIONS. Guest ordering, guest payments, and Restaurant Pilot Mode stay off. ";
}

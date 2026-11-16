/**
 * Local demonstration entry only.
 * Does not enable Restaurant Pilot Mode, guest ordering, or guest payments.
 */
export function isRestaurantDemo(search) {
  return new URLSearchParams(String(search || "")).get("demo") === "1";
}

export function isRestaurantDemoDatabase(search) {
  const params = new URLSearchParams(String(search || ""));
  return params.get("demo") === "1" && params.get("restaurant-db") === "1";
}

export function demoBannerPrefix() {
  return "DEMO MODE — NOT LIVE RESTAURANT OPERATIONS. Guest ordering, guest payments, and Restaurant Pilot Mode stay off. ";
}

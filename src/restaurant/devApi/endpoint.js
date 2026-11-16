function alignLocalApiHost(base) {
  const configured = String(base || "").trim().replace(/\/$/, "");
  if (!configured || typeof window === "undefined" || !window.location?.hostname) return configured;
  try {
    const url = new URL(configured);
    const pageHost = window.location.hostname;
    const localHosts = new Set(["127.0.0.1", "localhost"]);
    if (localHosts.has(url.hostname) && localHosts.has(pageHost) && url.hostname !== pageHost) {
      url.hostname = pageHost;
    }
    return url.toString().replace(/\/$/, "");
  } catch {
    return configured;
  }
}

export function resolveRestaurantApiBase({ api = "", hosted = "", localBase = "" } = {}) {
  const configured = String(api || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  if (hosted === "1") return "/api/restaurant";
  return localBase;
}

export function restaurantApiBase() {
  const configured = String(process.env.REACT_APP_RESTAURANT_API || "").trim().replace(/\/$/, "");
  if (configured) return alignLocalApiHost(configured);
  if (process.env.REACT_APP_RESTAURANT_HOSTED === "1") return "/api/restaurant";
  if (process.env.NODE_ENV !== "production") {
    const host = typeof window !== "undefined" && window.location?.hostname === "localhost"
      ? "localhost"
      : "127.0.0.1";
    return `http://${host}:4197`;
  }
  return "";
}

export function usesHostedRestaurantAuth() {
  return process.env.REACT_APP_RESTAURANT_HOSTED === "1";
}

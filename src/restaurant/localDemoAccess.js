/**
 * Passwordless staff sessions for the local restaurant demo.
 * The API still looks up the staff grant and stores a session token.
 * This never applies on a hosted, preview, or non-loopback server.
 */

export const LOCAL_DEMO_STAFF = Object.freeze([
  Object.freeze({ email: "manager.khobar@nac.test", role: "manager", branchId: "khobar" }),
  Object.freeze({ email: "host.khobar@nac.test", role: "host", branchId: "khobar" }),
  Object.freeze({ email: "waiter.khobar@nac.test", role: "waiter", branchId: "khobar" }),
  Object.freeze({ email: "kitchen.khobar@nac.test", role: "kitchen", branchId: "khobar" }),
  Object.freeze({ email: "cashier.khobar@nac.test", role: "cashier", branchId: "khobar" }),
  Object.freeze({ email: "supervisor.khobar@nac.test", role: "supervisor", branchId: "khobar" }),
  Object.freeze({ email: "runner.khobar@nac.test", role: "food_runner", branchId: "khobar" }),
  Object.freeze({ email: "beverage.khobar@nac.test", role: "beverage_runner", branchId: "khobar" }),
  Object.freeze({ email: "barista.khobar@nac.test", role: "barista", branchId: "khobar" }),
  Object.freeze({ email: "cleaner.khobar@nac.test", role: "cleaner", branchId: "khobar" }),
  Object.freeze({ email: "maintenance.khobar@nac.test", role: "maintenance", branchId: "khobar" }),
  Object.freeze({ email: "floor.khobar@nac.test", role: "waiter", branchId: "khobar" }),
]);

export function localDemoAccount(role, branchId = "khobar") {
  return LOCAL_DEMO_STAFF.find((row) => row.role === role && row.branchId === branchId) || null;
}

export function localDemoAccountByEmail(email, role) {
  const found = LOCAL_DEMO_STAFF.find((row) => row.email === String(email || "").toLowerCase());
  if (!found || (role && found.role !== role)) return null;
  return found;
}

export function isLoopbackHost(value) {
  const host = String(value || "").trim().replace(/^\[|\]$/g, "").split("%")[0].replace(/^::ffff:/, "");
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}

export function isPrivateLanHost(value) {
  const host = String(value || "").trim().replace(/^\[|\]$/g, "").split("%")[0].replace(/^::ffff:/, "");
  if (isLoopbackHost(host)) return true;
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

export function localDemoSessionAllowed({
  demoEnabled = false,
  hostedPlatform = false,
  remoteAddress = "",
  hostHeader = "",
  origin = "",
  lanEnabled: _lanPasswordless = false,
} = {}) {
  if (!demoEnabled || hostedPlatform) return false;
  // Passwordless sessions stay on loopback. A private-network flag does not issue them.
  const allowedHost = isLoopbackHost;
  if (!allowedHost(remoteAddress)) return false;
  const host = String(hostHeader || "").split(":")[0];
  if (!allowedHost(host)) return false;
  if (origin) {
    try {
      const url = new URL(origin);
      if (!allowedHost(url.hostname)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function localDemoBrowser() {
  if (typeof window === "undefined") return false;
  if (!isLoopbackHost(window.location.hostname)) return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("demo") === "1" && params.get("restaurant-db") === "1";
}

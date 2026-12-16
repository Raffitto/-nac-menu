/** Production hostnames never become staging, even if a build flag is copied. */

export const PRODUCTION_HOSTS = Object.freeze([
  "nac-os.netlify.app",
  "nacos.netlify.app",
  "nacmenu.netlify.app",
  "nac-khobar-reviews.netlify.app",
]);

export const STAGING_LABEL = "STAGING / TEST MODE";

export function isProductionHost(hostname = "") {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  return PRODUCTION_HOSTS.includes(host);
}

export function pinPadHostAllowed(hostname = "") {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].split(":")[0];
  if (!host || isProductionHost(host)) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  if (host.endsWith("--nac-os.netlify.app")) return true;
  if (host === "nac-os-staging.netlify.app" || host.endsWith("--nac-os-staging.netlify.app")) return true;
  return false;
}

/** Preview and staging hosts can open the restaurant PIN pad without the production staff account. */
export function stagingPinEntryRequested(hostname = "", search = "") {
  if (!pinPadHostAllowed(hostname)) return false;
  const query = String(search || "").replace(/^\?/, "");
  return new URLSearchParams(query).get("view") === "restaurant";
}

export function stagingPinRoutePath(pathname = "") {
  let path = String(pathname || "");
  for (const prefix of ["/api/restaurant", "/.netlify/functions/restaurant"]) {
    if (path === prefix || path.startsWith(`${prefix}/`)) path = path.slice(prefix.length) || "/";
  }
  return path === "/service/pin/pad" || path === "/service/pin/sync" || path === "/service/pin/bind";
}

export function nacStagingEnabled({
  staging = process.env.REACT_APP_NAC_STAGING,
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
} = {}) {
  return staging === "1" && !isProductionHost(hostname);
}

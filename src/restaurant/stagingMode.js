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

export function nacStagingEnabled({
  staging = process.env.REACT_APP_NAC_STAGING,
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
} = {}) {
  return staging === "1" && !isProductionHost(hostname);
}

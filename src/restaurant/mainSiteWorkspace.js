/** Explicit nac-os workspace. This is not a public demo and not a staging hostname. */

const PRIMARY_HOST = "nac-os.netlify.app";
const DEPLOY_HOST_SUFFIX = "--nac-os.netlify.app";

export function normalizeSiteHost(hostname = "") {
  return String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .split("%")[0]
    .split(":")[0];
}

export function isNacOsDeployHost(hostname = "") {
  const host = normalizeSiteHost(hostname);
  return host === PRIMARY_HOST || (host.endsWith(DEPLOY_HOST_SUFFIX) && host.length > DEPLOY_HOST_SUFFIX.length);
}

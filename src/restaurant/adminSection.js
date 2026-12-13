import { isRestaurantLoopback } from "./demoMode";
import { isNacOsDeployHost } from "./mainSiteWorkspace";
import { isProductionHost } from "./stagingMode";

/**
 * Restaurant OS inside the authenticated admin shell.
 * The nac-os flag opens that shell only on this site's own hostnames.
 * It does not authorize API calls. Service sessions still require the restaurant API.
 * Every other production hostname stays closed.
 */
export function restaurantAdminSectionEnabled({
  nodeEnv = process.env.NODE_ENV,
  netlify = process.env.NETLIFY,
  context = process.env.CONTEXT,
  hosted = process.env.REACT_APP_RESTAURANT_HOSTED,
  staging = process.env.REACT_APP_NAC_STAGING,
  mainSite = process.env.REACT_APP_RESTAURANT_MAIN_SITE,
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
} = {}) {
  if (mainSite === "1" && isNacOsDeployHost(hostname)) return true;
  if (isProductionHost(hostname)) return false;
  if (staging === "1") return true;
  if (nodeEnv === "production") return false;
  if (netlify === "true") return false;
  if (context === "production" || context === "deploy-preview" || context === "branch-deploy") return false;
  if (hosted === "1") return false;
  return isRestaurantLoopback(hostname);
}

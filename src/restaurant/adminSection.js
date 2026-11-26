import { isRestaurantLoopback } from "./demoMode";
import { isProductionHost } from "./stagingMode";

/**
 * Local admin-shell entry for Restaurant OS.
 * A production build, Netlify deploy, or hosted restaurant flag keeps the section closed.
 * The flag does not authorize API calls. Service sessions still require the restaurant API.
 */
export function restaurantAdminSectionEnabled({
  nodeEnv = process.env.NODE_ENV,
  netlify = process.env.NETLIFY,
  context = process.env.CONTEXT,
  hosted = process.env.REACT_APP_RESTAURANT_HOSTED,
  staging = process.env.REACT_APP_NAC_STAGING,
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
} = {}) {
  if (isProductionHost(hostname)) return false;
  if (staging === "1") return true;
  if (nodeEnv === "production") return false;
  if (netlify === "true") return false;
  if (context === "production" || context === "deploy-preview" || context === "branch-deploy") return false;
  if (hosted === "1") return false;
  return isRestaurantLoopback(hostname);
}

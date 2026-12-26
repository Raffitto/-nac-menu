import { isStagingCatalogueMode, PRODUCTION_PROJECT_REF } from "../lib/stagingCatalogueGuard";

// Only the existing staff origins and the live catalogue can use the immediate action.
export function usesLiveAvailability(hostname, url, staging = isStagingCatalogueMode()) {
  if (staging || !["nac-os.netlify.app", "nacos.netlify.app"].includes(hostname)) return false;
  try {
    return new URL(url).origin === `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
  } catch {
    return false;
  }
}

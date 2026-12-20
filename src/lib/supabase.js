import { createClient } from "@supabase/supabase-js";
import { nacAuthLock } from "./authLock";
import { fetchWithDeadline } from "./fetchDeadline";
import { assertHostedFrontendConfig } from "../restaurant/security/stagingTarget";
import { assertStagingCatalogueTarget } from "./stagingCatalogueGuard";

const frontendConfig = assertHostedFrontendConfig({
  REACT_APP_RESTAURANT_HOSTED: process.env.REACT_APP_RESTAURANT_HOSTED,
  REACT_APP_SUPABASE_URL: process.env.REACT_APP_SUPABASE_URL,
  REACT_APP_DATABASE_URL: process.env.REACT_APP_DATABASE_URL,
  REACT_APP_RESTAURANT_DATABASE_URL: process.env.REACT_APP_RESTAURANT_DATABASE_URL,
  REACT_APP_SUPABASE_SERVICE_ROLE: process.env.REACT_APP_SUPABASE_SERVICE_ROLE,
  REACT_APP_SUPABASE_SERVICE_ROLE_KEY: process.env.REACT_APP_SUPABASE_SERVICE_ROLE_KEY,
  REACT_APP_SERVICE_ROLE: process.env.REACT_APP_SERVICE_ROLE,
  REACT_APP_SERVICE_ROLE_KEY: process.env.REACT_APP_SERVICE_ROLE_KEY,
  REACT_APP_SUPABASE_DB_PASSWORD: process.env.REACT_APP_SUPABASE_DB_PASSWORD,
});
const catalogueConfig = assertStagingCatalogueTarget({
  REACT_APP_NAC_STAGING: process.env.REACT_APP_NAC_STAGING,
  REACT_APP_SUPABASE_URL: process.env.REACT_APP_SUPABASE_URL,
  hostname: typeof window !== "undefined" ? window.location.hostname : "",
});
const url = frontendConfig.ok && catalogueConfig.ok ? process.env.REACT_APP_SUPABASE_URL : "";
const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
  // eslint-disable-next-line no-console
  console.info("[supabase]", url ? "configured" : "missing REACT_APP_SUPABASE_URL");
}

/**
 * Single browser client: anonymous guests (no sign-in) use the anon JWT for inserts.
 * Staff open Analytics, sign in with Supabase Auth (authenticated JWT) for SELECT on menu_events.
 * Session is persisted so the analytics dashboard stays signed in across refresh.
 */
export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        global: { fetch: fetchWithDeadline },
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: "nac-menu-supabase-auth",
          lock: nacAuthLock,
        },
      })
    : null;

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

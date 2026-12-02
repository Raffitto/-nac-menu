import "./stagingCataloguePath.mjs";
import { handleWebRequest } from "../../scripts/local-restaurant/server.mjs";
import { PRODUCTION_PROJECT_REF, assertStagingDatabaseUrl, assertStagingSupabaseUrl } from "../../src/restaurant/security/stagingTarget.js";

function setting(name) {
  const env = globalThis.Netlify?.env;
  const value = env?.get?.(name) || process.env[name] || "";
  return String(value);
}

function closed(status, reason) {
  return Response.json({
    ok: false,
    reason,
    production: false,
    restaurantPilot: false,
    guestOrdering: false,
    guestPayments: false,
    paymentCaptured: false,
  }, { status });
}

export default async (req) => {
  const databaseUrl = setting("RESTAURANT_DATABASE_URL");
  const supabaseUrl = setting("SUPABASE_URL");
  const anonKey = setting("SUPABASE_ANON_KEY");
  const target = assertStagingDatabaseUrl(databaseUrl);
  if (!target.ok) return closed(503, target.reason);
  const sbTarget = assertStagingSupabaseUrl(supabaseUrl);
  if (!sbTarget.ok) return closed(503, sbTarget.reason);
  if (!anonKey) return closed(503, "service_unavailable");
  if (supabaseUrl.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return closed(503, "production_database");
  if (setting("NODE_TLS_REJECT_UNAUTHORIZED") === "0") return closed(503, "database_tls_insecure");
  if (setting("PGOPTIONS").trim()) return closed(503, "database_options_forbidden");
  process.env.RESTAURANT_AUTH_MODE = "supabase";
  process.env.RESTAURANT_DATABASE_URL = databaseUrl;
  process.env.RESTAURANT_DATABASE_CA = setting("RESTAURANT_DATABASE_CA");
  process.env.SUPABASE_URL = supabaseUrl;
  process.env.SUPABASE_ANON_KEY = anonKey;
  process.env.NAC_STAGING = setting("NAC_STAGING") === "1" ? "1" : "";
  process.env.RESTAURANT_CONSUMPTION = setting("RESTAURANT_CONSUMPTION") === "staging" ? "staging" : "";
  process.env.FOODICS_WRITES = "off";
  process.env.GUEST_NOTIFICATIONS = "off";
  process.env.PAYMENTS = "simulated";
  const timeout = new Promise((resolve) => {
    setTimeout(() => resolve(closed(503, "timeout")), 20000);
  });
  try {
    return await Promise.race([handleWebRequest(req), timeout]);
  } catch {
    return closed(503, "service_unavailable");
  }
};

export const config = {
  path: ["/api/restaurant", "/api/restaurant/*"],
  includedFiles: ["src/catalogue/guest-menu-baseline-khobar.json"],
};

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "./stagingCataloguePath.mjs";
import { handleWebRequest, takeDeferredWork } from "../../scripts/local-restaurant/server.mjs";
import { isNacOsDeployHost } from "../../src/restaurant/mainSiteWorkspace.js";
import { pinPadHostAllowed, stagingPinRoutePath } from "../../src/restaurant/stagingMode.js";
import {
  PRODUCTION_PROJECT_REF,
  assertIsolatedRestaurantDatabaseUrl,
  assertProductionIdentityUrl,
  assertStagingCredentialPair,
} from "../../src/restaurant/security/stagingTarget.js";

function bundledCertificate() {
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), "supabase-root-2021.pem"),
    join(process.cwd(), "netlify/functions/supabase-root-2021.pem"),
  ];
  for (const path of candidates) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // The next candidate is the included-files path.
    }
  }
  return "";
}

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

function requestHost(req) {
  const forwarded = settingHeader(req, "x-forwarded-host");
  const host = forwarded || settingHeader(req, "host");
  return host.split(",")[0].trim();
}

function settingHeader(req, name) {
  return String(req.headers.get(name) || "");
}

function copyStagingRealtime() {
  const url = setting("RESTAURANT_STAGING_SUPABASE_URL");
  const anonKey = setting("RESTAURANT_STAGING_SUPABASE_ANON_KEY");
  const serviceKey = setting("RESTAURANT_STAGING_SUPABASE_SERVICE_ROLE_KEY") || setting("SUPABASE_SERVICE_ROLE_KEY");
  if (url) process.env.RESTAURANT_STAGING_SUPABASE_URL = url;
  if (anonKey) process.env.RESTAURANT_STAGING_SUPABASE_ANON_KEY = anonKey;
  if (serviceKey) process.env.RESTAURANT_STAGING_SUPABASE_SERVICE_ROLE_KEY = serviceKey;
}

function lockOperations() {
  process.env.RESTAURANT_AUTH_MODE = "supabase";
  process.env.RESTAURANT_CONSUMPTION = "";
  process.env.FOODICS_WRITES = "off";
  process.env.GUEST_NOTIFICATIONS = "off";
  process.env.PAYMENTS = "simulated";
  process.env.LOCAL_RESTAURANT_DEMO = "";
}

function transportClosed() {
  if (setting("NODE_TLS_REJECT_UNAUTHORIZED") === "0") return closed(503, "database_tls_insecure");
  if (setting("PGOPTIONS").trim()) return closed(503, "database_options_forbidden");
  return null;
}

function mainSiteRequest(req) {
  const host = requestHost(req);
  if (!isNacOsDeployHost(host)) return closed(403, "host_forbidden");
  const origin = settingHeader(req, "origin");
  if (origin) {
    try {
      if (!isNacOsDeployHost(new URL(origin).hostname)) return closed(403, "host_forbidden");
    } catch {
      return closed(403, "host_forbidden");
    }
  }
  const authorization = settingHeader(req, "authorization");
  const pinRoute = pinPadHostAllowed(host.split(":")[0]) && stagingPinRoutePath(new URL(req.url).pathname);
  if (!pinRoute && !/^Bearer\s+\S+/.test(authorization)) return closed(401, "sign_in_required");
  const databaseUrl = setting("RESTAURANT_DATABASE_URL");
  const projectRef = setting("RESTAURANT_PROJECT_REF");
  const database = assertIsolatedRestaurantDatabaseUrl(databaseUrl, projectRef);
  if (!database.ok) return closed(503, database.reason);
  if (databaseUrl.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return closed(503, "production_database");
  const identityUrl = setting("NAC_IDENTITY_SUPABASE_URL") || setting("REACT_APP_SUPABASE_URL");
  const identity = assertProductionIdentityUrl(identityUrl);
  if (!identity.ok) return closed(503, identity.reason);
  const anonKey = setting("NAC_IDENTITY_SUPABASE_ANON_KEY") || setting("REACT_APP_SUPABASE_ANON_KEY");
  if (!anonKey) return closed(503, "service_unavailable");
  const transport = transportClosed();
  if (transport) return transport;
  lockOperations();
  const previewHost = pinPadHostAllowed(host.split(":")[0]);
  if (previewHost) {
    process.env.RESTAURANT_CONSUMPTION = "staging";
    process.env.NAC_STAGING = "1";
  } else {
    process.env.NAC_STAGING = "";
  }
  process.env.RESTAURANT_MAIN_SITE = "1";
  process.env.RESTAURANT_IDENTITY_IS_PRODUCTION = "1";
  process.env.RESTAURANT_DATABASE_URL = databaseUrl;
  process.env.RESTAURANT_DATABASE_CA = setting("RESTAURANT_DATABASE_CA") || bundledCertificate();
  process.env.SUPABASE_URL = identityUrl;
  process.env.SUPABASE_ANON_KEY = anonKey;
  copyStagingRealtime();
  return null;
}

export default async (req, context) => {
  if (setting("RESTAURANT_MAIN_SITE") === "1") {
    const refused = mainSiteRequest(req);
    if (refused) return refused;
  } else {
    const databaseUrl = setting("RESTAURANT_DATABASE_URL");
    const supabaseUrl = setting("SUPABASE_URL");
    const anonKey = setting("SUPABASE_ANON_KEY");
    const target = assertStagingCredentialPair(databaseUrl, supabaseUrl);
    if (!target.ok) return closed(503, target.reason);
    if (!anonKey) return closed(503, "service_unavailable");
    if (supabaseUrl.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return closed(503, "production_database");
    const transport = transportClosed();
    if (transport) return transport;
    lockOperations();
    process.env.RESTAURANT_MAIN_SITE = "";
    process.env.RESTAURANT_IDENTITY_IS_PRODUCTION = "";
    process.env.RESTAURANT_DATABASE_URL = databaseUrl;
    process.env.RESTAURANT_DATABASE_CA = setting("RESTAURANT_DATABASE_CA");
    process.env.SUPABASE_URL = supabaseUrl;
    process.env.SUPABASE_ANON_KEY = anonKey;
    process.env.NAC_STAGING = setting("NAC_STAGING") === "1" ? "1" : "";
    copyStagingRealtime();
  }
  const timeout = new Promise((resolve) => {
    setTimeout(() => resolve(closed(503, "timeout")), 20000);
  });
  try {
    const response = await Promise.race([handleWebRequest(req), timeout]);
    const jobs = takeDeferredWork(response);
    if (jobs.length && context?.waitUntil) {
      context.waitUntil(Promise.all(jobs.map((job) => Promise.resolve().then(job).catch(() => {}))));
    } else {
      jobs.forEach((job) => Promise.resolve().then(job).catch(() => {}));
    }
    return response;
  } catch {
    return closed(503, "service_unavailable");
  }
};

export const config = {
  path: ["/api/restaurant", "/api/restaurant/*"],
  region: "syd",
  includedFiles: [
    "src/catalogue/guest-menu-baseline-khobar.json",
    "netlify/functions/supabase-root-2021.pem",
  ],
};

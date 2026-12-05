export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";
export const STAGING_PROJECT_REF = "stfwvpnmguzbrkwqvmov";
const STAGING_API_HOST = `${STAGING_PROJECT_REF}.supabase.co`;
const STAGING_DATABASE_HOST = `db.${STAGING_PROJECT_REF}.supabase.co`;
const FRONTEND_SECRET_NAMES = [
  "REACT_APP_DATABASE_URL",
  "REACT_APP_RESTAURANT_DATABASE_URL",
  "REACT_APP_SUPABASE_SERVICE_ROLE",
  "REACT_APP_SUPABASE_SERVICE_ROLE_KEY",
  "REACT_APP_SERVICE_ROLE",
  "REACT_APP_SERVICE_ROLE_KEY",
  "REACT_APP_SUPABASE_DB_PASSWORD",
];

function decodePercentTokens(text) {
  return String(text || "").replace(/(?:%[0-9a-fA-F]{2})+/g, (seq) => {
    try {
      return decodeURIComponent(seq);
    } catch {
      return seq.replace(/%[0-9a-fA-F]{2}/g, (hex) => String.fromCharCode(parseInt(hex.slice(1), 16)));
    }
  });
}

function safeDecode(value) {
  let current = String(value || "");
  for (let i = 0; i < 3; i += 1) {
    const next = decodePercentTokens(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

export function containsProductionProjectRef(value) {
  const raw = String(value || "");
  if (!raw) return false;
  if (raw.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return true;
  if (safeDecode(raw).toLowerCase().includes(PRODUCTION_PROJECT_REF)) return true;
  return false;
}

/**
 * Accept only https://stfwvpnmguzbrkwqvmov.supabase.co.
 * Production is refused first, including percent-encoded forms.
 * Any other host, including another Supabase project, is refused.
 */
export function assertStagingSupabaseUrl(supabaseUrl) {
  const raw = String(supabaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "service_unavailable" };
  if (containsProductionProjectRef(raw)) return { ok: false, reason: "production_database" };
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: "service_unavailable" };
  }
  if (
    containsProductionProjectRef(parsed.hostname)
    || containsProductionProjectRef(parsed.username)
    || containsProductionProjectRef(parsed.password)
    || containsProductionProjectRef(parsed.pathname)
    || containsProductionProjectRef(parsed.search)
  ) {
    return { ok: false, reason: "production_database" };
  }
  const host = safeDecode(parsed.hostname || "").toLowerCase();
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || host !== STAGING_API_HOST) {
    return { ok: false, reason: "supabase_project_forbidden" };
  }
  return { ok: true };
}

/** Recipe handlers with no URL stay local. A hosted URL must be the staging project. */
export function recipeProjectRefusal(supabaseUrl) {
  const raw = String(supabaseUrl || "").trim();
  if (!raw) return null;
  const target = assertStagingSupabaseUrl(raw);
  return target.ok ? null : target;
}

/**
 * The public menu build may keep its own Supabase URL.
 * A hosted restaurant build may use only the staging project, and a
 * REACT_APP_ name must never carry a database URL or service-role key.
 */
export function assertHostedFrontendConfig(env = {}) {
  for (const name of FRONTEND_SECRET_NAMES) {
    if (String(env[name] || "").trim()) return { ok: false, reason: "frontend_secret_forbidden" };
  }
  if (String(env.REACT_APP_RESTAURANT_HOSTED || "") !== "1") return { ok: true, hosted: false };
  const target = assertStagingSupabaseUrl(env.REACT_APP_SUPABASE_URL || "");
  if (!target.ok) return { ...target, hosted: true };
  return { ok: true, hosted: true };
}

function databaseIdentity(parsed) {
  const host = safeDecode(parsed.hostname || "").toLowerCase();
  const username = safeDecode(parsed.username || "");
  const role = username.split(".")[0];
  const userRef = username.includes(".") ? username.slice(role.length + 1).toLowerCase() : "";
  return { host, role, userRef };
}

/**
 * The hosted restaurant function may use only nac_restaurant_api on the
 * staging project. A hosted URL is accepted only when its database host is
 * db.stfwvpnmguzbrkwqvmov.supabase.co, or when a pooler host carries that
 * exact project ref on the user. Any other Supabase project is refused.
 * The production ref is still refused first, including percent-encoded forms.
 */
export function assertStagingDatabaseUrl(databaseUrl) {
  const raw = String(databaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "database_missing" };
  if (containsProductionProjectRef(raw)) return { ok: false, reason: "production_database" };
  let parsed;
  try {
    parsed = new URL(raw.replace(/^postgres(ql)?:\/\//, "http://"));
  } catch {
    return { ok: false, reason: "database_url_invalid" };
  }
  if (
    containsProductionProjectRef(parsed.hostname)
    || containsProductionProjectRef(parsed.username)
    || containsProductionProjectRef(parsed.pathname)
  ) {
    return { ok: false, reason: "production_database" };
  }
  const { host, role, userRef } = databaseIdentity(parsed);
  if (role !== "nac_restaurant_api") return { ok: false, reason: "database_role_forbidden" };
  const pooler = host.endsWith(".pooler.supabase.com")
    && host !== "pooler.supabase.com"
    && !host.startsWith(".");
  const direct = host === STAGING_DATABASE_HOST;
  if (!direct && !pooler) {
    if (host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com")) {
      return { ok: false, reason: "database_project_forbidden" };
    }
    return { ok: false, reason: "database_host_forbidden" };
  }
  if (direct) {
    if (userRef && userRef !== STAGING_PROJECT_REF) return { ok: false, reason: "database_project_forbidden" };
    return { ok: true };
  }
  if (userRef !== STAGING_PROJECT_REF) return { ok: false, reason: "database_project_forbidden" };
  return { ok: true };
}

export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";
export const RETIRED_STAGING_PROJECT_REF = "stfwvpnmguzbrkwqvmov";
export const STAGING_PROJECT_REF = "tilzbcxvaehcgygqdzkx";
export const STAGING_POOLER_HOST = "aws-1-ap-southeast-2.pooler.supabase.com";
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

function containsProjectRef(value, ref) {
  const raw = String(value || "");
  if (!raw || !ref) return false;
  const needle = ref.toLowerCase();
  if (raw.toLowerCase().includes(needle)) return true;
  if (safeDecode(raw).toLowerCase().includes(needle)) return true;
  return false;
}

export function containsProductionProjectRef(value) {
  return containsProjectRef(value, PRODUCTION_PROJECT_REF);
}

export function containsRetiredStagingProjectRef(value) {
  return containsProjectRef(value, RETIRED_STAGING_PROJECT_REF);
}

/**
 * Accept only https://tilzbcxvaehcgygqdzkx.supabase.co.
 * Production is refused first, including percent-encoded forms.
 * The retired staging ref is refused next. Any other host is refused.
 */
export function assertStagingSupabaseUrl(supabaseUrl) {
  const raw = String(supabaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "service_unavailable" };
  if (containsProductionProjectRef(raw)) return { ok: false, reason: "production_database" };
  if (containsRetiredStagingProjectRef(raw)) return { ok: false, reason: "retired_staging_project" };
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
  if (
    containsRetiredStagingProjectRef(parsed.hostname)
    || containsRetiredStagingProjectRef(parsed.username)
    || containsRetiredStagingProjectRef(parsed.password)
    || containsRetiredStagingProjectRef(parsed.pathname)
    || containsRetiredStagingProjectRef(parsed.search)
  ) {
    return { ok: false, reason: "retired_staging_project" };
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
 * The hosted restaurant function may use only nac_restaurant_api on
 * tilzbcxvaehcgygqdzkx. A hosted URL is accepted only when its database host
 * is db.tilzbcxvaehcgygqdzkx.supabase.co, or when the user is that project on
 * aws-1-ap-southeast-2.pooler.supabase.com. Production and the retired
 * staging ref are refused first, including percent-encoded forms.
 */
export function assertStagingDatabaseUrl(databaseUrl) {
  const raw = String(databaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "database_missing" };
  if (containsProductionProjectRef(raw)) return { ok: false, reason: "production_database" };
  if (containsRetiredStagingProjectRef(raw)) return { ok: false, reason: "retired_staging_project" };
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
  if (
    containsRetiredStagingProjectRef(parsed.hostname)
    || containsRetiredStagingProjectRef(parsed.username)
    || containsRetiredStagingProjectRef(parsed.pathname)
  ) {
    return { ok: false, reason: "retired_staging_project" };
  }
  const { host, role, userRef } = databaseIdentity(parsed);
  if (role !== "nac_restaurant_api") return { ok: false, reason: "database_role_forbidden" };
  if (userRef && userRef !== STAGING_PROJECT_REF) return { ok: false, reason: "database_project_forbidden" };
  const direct = host === STAGING_DATABASE_HOST;
  const pooler = host === STAGING_POOLER_HOST;
  if (!direct && !pooler) {
    if (host.endsWith(".supabase.co")) return { ok: false, reason: "database_project_forbidden" };
    return { ok: false, reason: "database_host_forbidden" };
  }
  if (pooler && userRef !== STAGING_PROJECT_REF) return { ok: false, reason: "database_project_forbidden" };
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (pooler && port !== 5432) return { ok: false, reason: "database_port_forbidden" };
  return { ok: true };
}

/**
 * A hosted function must not pair the staging API with another project's database.
 * Both values have to name tilzbcxvaehcgygqdzkx.
 */
export function assertStagingCredentialPair(databaseUrl, supabaseUrl) {
  const database = assertStagingDatabaseUrl(databaseUrl);
  if (!database.ok) return database;
  const api = assertStagingSupabaseUrl(supabaseUrl);
  if (!api.ok) return api;
  const apiRef = safeDecode(new URL(String(supabaseUrl).trim()).hostname).toLowerCase().split(".")[0];
  const parsed = new URL(String(databaseUrl).trim().replace(/^postgres(ql)?:\/\//, "http://"));
  const identity = databaseIdentity(parsed);
  const databaseRef = identity.userRef || (identity.host === STAGING_DATABASE_HOST ? STAGING_PROJECT_REF : "");
  if (apiRef !== STAGING_PROJECT_REF || databaseRef !== STAGING_PROJECT_REF) {
    return { ok: false, reason: "credential_project_mismatch" };
  }
  return { ok: true };
}

const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;

function forbiddenActivityRef(ref) {
  if (ref === PRODUCTION_PROJECT_REF) return "production_database";
  if (ref === RETIRED_STAGING_PROJECT_REF) return "retired_staging_project";
  if (ref === STAGING_PROJECT_REF) return "staging_activity_forbidden";
  return "";
}

/** Read-only identity for the existing main OS. Not a restaurant database. */
export function assertProductionIdentityUrl(supabaseUrl) {
  const raw = String(supabaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "service_unavailable" };
  if (containsRetiredStagingProjectRef(raw)) return { ok: false, reason: "retired_staging_project" };
  if (containsProjectRef(raw, STAGING_PROJECT_REF)) return { ok: false, reason: "staging_activity_forbidden" };
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: "service_unavailable" };
  }
  const host = safeDecode(parsed.hostname || "").toLowerCase();
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
    return { ok: false, reason: "identity_project_forbidden" };
  }
  if (host !== `${PRODUCTION_PROJECT_REF}.supabase.co`) {
    return { ok: false, reason: "identity_project_forbidden" };
  }
  return { ok: true };
}

/**
 * The main-site build keeps the existing business Supabase URL.
 * A restaurant database URL or service-role key must not be in the frontend.
 */
export function assertMainSiteFrontendConfig(env = {}) {
  for (const name of FRONTEND_SECRET_NAMES) {
    if (String(env[name] || "").trim()) return { ok: false, reason: "frontend_secret_forbidden" };
  }
  if (String(env.REACT_APP_RESTAURANT_MAIN_SITE || "") !== "1") return { ok: true, mainSite: false };
  const identity = assertProductionIdentityUrl(env.REACT_APP_SUPABASE_URL || "");
  if (!identity.ok) return { ...identity, mainSite: true };
  return { ok: true, mainSite: true };
}

/**
 * Synthetic restaurant activity uses one explicit project.
 * Production, the retired project, and the staging activity project are refused.
 */
export function assertIsolatedRestaurantDatabaseUrl(databaseUrl, projectRef) {
  const ref = String(projectRef || "").trim().toLowerCase();
  const forbidden = forbiddenActivityRef(ref);
  if (forbidden) return { ok: false, reason: forbidden };
  if (!PROJECT_REF_PATTERN.test(ref)) return { ok: false, reason: "database_project_forbidden" };
  const raw = String(databaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "database_missing" };
  if (containsProductionProjectRef(raw)) return { ok: false, reason: "production_database" };
  if (containsRetiredStagingProjectRef(raw)) return { ok: false, reason: "retired_staging_project" };
  if (containsProjectRef(raw, STAGING_PROJECT_REF)) return { ok: false, reason: "staging_activity_forbidden" };
  let parsed;
  try {
    parsed = new URL(raw.replace(/^postgres(ql)?:\/\//, "http://"));
  } catch {
    return { ok: false, reason: "database_url_invalid" };
  }
  const { host, role, userRef } = databaseIdentity(parsed);
  if (role !== "nac_restaurant_api") return { ok: false, reason: "database_role_forbidden" };
  if (userRef && userRef !== ref) return { ok: false, reason: "database_project_forbidden" };
  const direct = host === `db.${ref}.supabase.co`;
  const pooler = host.endsWith(".pooler.supabase.com") && !host.includes(PRODUCTION_PROJECT_REF);
  if (!direct && !pooler) return { ok: false, reason: "database_host_forbidden" };
  if (pooler && userRef !== ref) return { ok: false, reason: "database_project_forbidden" };
  if (direct && userRef) return { ok: false, reason: "database_project_forbidden" };
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (port !== 5432) return { ok: false, reason: "database_port_forbidden" };
  return { ok: true, projectRef: ref };
}

export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";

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

/** Reject production project refs in SUPABASE_URL, including percent-encoded forms. */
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
    || containsProductionProjectRef(parsed.pathname)
  ) {
    return { ok: false, reason: "production_database" };
  }
  return { ok: true };
}

/** The hosted restaurant function may use only the staging API role. */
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
  const host = parsed.hostname;
  const supabaseHost = host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com");
  if (!supabaseHost) return { ok: false, reason: "database_host_forbidden" };
  const role = safeDecode(parsed.username || "").split(".")[0];
  if (role !== "nac_restaurant_api") return { ok: false, reason: "database_role_forbidden" };
  return { ok: true };
}

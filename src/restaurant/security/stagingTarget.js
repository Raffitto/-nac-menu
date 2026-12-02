export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";

/** The hosted restaurant function may use only the staging API role. */
export function assertStagingDatabaseUrl(databaseUrl) {
  const raw = String(databaseUrl || "").trim();
  if (!raw) return { ok: false, reason: "database_missing" };
  if (raw.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return { ok: false, reason: "production_database" };
  let parsed;
  try {
    parsed = new URL(raw.replace(/^postgres(ql)?:\/\//, "http://"));
  } catch {
    return { ok: false, reason: "database_url_invalid" };
  }
  const host = parsed.hostname;
  const supabaseHost = host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com");
  if (!supabaseHost) return { ok: false, reason: "database_host_forbidden" };
  const role = decodeURIComponent(parsed.username || "").split(".")[0];
  if (role !== "nac_restaurant_api") return { ok: false, reason: "database_role_forbidden" };
  return { ok: true };
}

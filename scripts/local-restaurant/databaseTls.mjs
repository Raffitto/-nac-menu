import fs from "node:fs";
import { STAGING_POOLER_HOST, assertStagingDatabaseUrl, containsProductionProjectRef } from "../../src/restaurant/security/stagingTarget.js";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const INSECURE_SSLMODES = new Set(["disable", "allow", "prefer", "no-verify"]);
const INSECURE_SSL_FLAGS = new Set(["0", "false", "no-verify"]);

export class DatabaseTargetError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "DatabaseTargetError";
    this.reason = reason;
  }
}

function parseDatabaseUrl(databaseUrl) {
  try {
    return new URL(String(databaseUrl || "").trim().replace(/^postgres(ql)?:\/\//, "http://"));
  } catch {
    throw new DatabaseTargetError("database_url_invalid");
  }
}

export function isLoopbackDatabaseHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return LOOPBACK_HOSTS.has(host) || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

function configuredCa(env) {
  const inline = String(env.RESTAURANT_DATABASE_CA || "").replace(/\\n/g, "\n").trim();
  const file = String(env.RESTAURANT_DATABASE_CA_FILE || "").trim();
  const pem = inline || (file ? fs.readFileSync(file, "utf8") : "");
  if (!pem) return undefined;
  if (!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(pem)) {
    throw new DatabaseTargetError("database_ca_invalid");
  }
  return pem;
}

/**
 * Builds the pg pool options for the restaurant API role.
 *
 * Loopback targets (local Postgres, the Docker journey database) keep the plain
 * non-TLS profile. Every other target is a hosted database: it must pass the
 * staging target guard and every connection verifies the server certificate
 * against the default trust store or the pinned CA in RESTAURANT_DATABASE_CA.
 * The URL's own ssl query parameters and the PG* environment never weaken this,
 * because the pool receives explicit fields instead of the connection string.
 */
export function restaurantPoolConfig(databaseUrl, env = process.env, options = {}) {
  if (containsProductionProjectRef(databaseUrl)) throw new DatabaseTargetError("production_database");
  const parsed = parseDatabaseUrl(databaseUrl);
  const host = parsed.hostname;
  const base = {
    host: host.replace(/^\[|\]$/g, ""),
    port: parsed.port ? Number(parsed.port) : 5432,
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")) || undefined,
    user: decodeURIComponent(parsed.username || "") || undefined,
    password: decodeURIComponent(parsed.password || "") || undefined,
    options: "",
  };
  if (isLoopbackDatabaseHost(host)) return { profile: "local", config: { ...base, ssl: false } };

  const target = assertStagingDatabaseUrl(databaseUrl);
  if (!target.ok) throw new DatabaseTargetError(target.reason);
  // Supavisor transaction mode. A fresh session-mode connection was the multi-second write.
  // LISTEN stays on the session port. set_config in these handlers is transaction-local.
  if (host === STAGING_POOLER_HOST && options.session !== true) base.port = 6543;
  if (env?.NODE_TLS_REJECT_UNAUTHORIZED === "0" || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new DatabaseTargetError("database_tls_insecure");
  }
  if (String(env?.PGOPTIONS || "").trim() || String(process.env.PGOPTIONS || "").trim()) {
    throw new DatabaseTargetError("database_options_forbidden");
  }
  const sslmode = String(parsed.searchParams.get("sslmode") || "").toLowerCase();
  const sslFlag = String(parsed.searchParams.get("ssl") || "").toLowerCase();
  if (INSECURE_SSLMODES.has(sslmode) || INSECURE_SSL_FLAGS.has(sslFlag)) {
    throw new DatabaseTargetError("database_tls_insecure");
  }
  const ca = configuredCa(env);
  return {
    profile: "hosted",
    config: {
      ...base,
      ssl: { rejectUnauthorized: true, servername: base.host, ...(ca ? { ca } : {}) },
    },
  };
}

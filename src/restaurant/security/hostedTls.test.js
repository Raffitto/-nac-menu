/**
 * @jest-environment node
 */
import { execFileSync } from "child_process";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";
import tls from "tls";
import pg from "pg";
import { restaurantPoolConfig } from "../../../scripts/local-restaurant/databaseTls.mjs";
import { PRODUCTION_PROJECT_REF, STAGING_PROJECT_REF, assertStagingDatabaseUrl, assertStagingSupabaseUrl } from "./stagingTarget";

const STAGING_HOST = `db.${STAGING_PROJECT_REF}.supabase.co`;
const HOSTED_URL = `postgresql://nac_restaurant_api:pw@${STAGING_HOST}:5432/postgres`;
const AUTH_OK = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);
const READY = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);

let dir;
let trusted;
let other;
const servers = [];

function makeCertificate(name, host) {
  const conf = path.join(dir, `${name}.cnf`);
  fs.writeFileSync(conf, [
    "[req]", "distinguished_name=dn", "x509_extensions=ext", "prompt=no",
    "[dn]", `CN=${host}`,
    "[ext]", `subjectAltName=DNS:${host}`, "basicConstraints=critical,CA:TRUE",
    "",
  ].join("\n"));
  const keyFile = path.join(dir, `${name}.key`);
  const certFile = path.join(dir, `${name}.crt`);
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
    "-keyout", keyFile, "-out", certFile, "-config", conf,
  ], { stdio: "pipe" });
  return { key: fs.readFileSync(keyFile, "utf8"), cert: fs.readFileSync(certFile, "utf8") };
}

function answerStartup(socket) {
  socket.once("data", () => socket.write(Buffer.concat([AUTH_OK, READY])));
  socket.on("error", () => {});
}

function listen(onConnection) {
  return new Promise((resolve) => {
    const server = net.createServer(onConnection);
    servers.push(server);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function tlsPostgres(material) {
  return listen((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write("S");
      const secure = new tls.TLSSocket(socket, { isServer: true, key: material.key, cert: material.cert });
      secure.on("error", () => {});
      answerStartup(secure);
    });
  });
}

function plainPostgres() {
  return listen(answerStartup);
}

async function connectOnce(config) {
  const pool = new pg.Pool({ ...config, max: 1, connectionTimeoutMillis: 4000 });
  try {
    const client = await pool.connect();
    client.release();
  } finally {
    await pool.end().catch(() => {});
  }
}

function hostedConfigFor(port, env = {}) {
  const { config, profile } = restaurantPoolConfig(HOSTED_URL, env);
  expect(profile).toBe("hosted");
  return { ...config, host: "127.0.0.1", port };
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nac-hosted-tls-"));
  trusted = makeCertificate("trusted", STAGING_HOST);
  other = makeCertificate("other", STAGING_HOST);
});

afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("hosted PostgreSQL TLS verification", () => {
  test("hosted profile always verifies the server certificate", () => {
    const { config } = restaurantPoolConfig(HOSTED_URL, {});
    expect(config.ssl.rejectUnauthorized).toBe(true);
    expect(config.ssl.servername).toBe(STAGING_HOST);
    expect(config.connectionString).toBeUndefined();
  });

  test("a self-signed certificate that is not trusted fails cleanly", async () => {
    const port = await tlsPostgres(trusted);
    await expect(connectOnce(hostedConfigFor(port))).rejects.toThrow(/self[- ]signed|unable to verify|certificate/i);
  });

  test("a certificate from a different pinned CA fails cleanly", async () => {
    const port = await tlsPostgres(trusted);
    const config = hostedConfigFor(port, { RESTAURANT_DATABASE_CA: other.cert });
    await expect(connectOnce(config)).rejects.toThrow(/self[- ]signed|unable to verify|certificate/i);
  });

  test("a certificate that matches the pinned CA connects", async () => {
    const port = await tlsPostgres(trusted);
    await expect(connectOnce(hostedConfigFor(port, { RESTAURANT_DATABASE_CA: trusted.cert }))).resolves.toBeUndefined();
  });

  test("an escaped-newline CA from a hosting environment variable is accepted", async () => {
    const port = await tlsPostgres(trusted);
    const escaped = trusted.cert.trim().replace(/\n/g, "\\n");
    await expect(connectOnce(hostedConfigFor(port, { RESTAURANT_DATABASE_CA: escaped }))).resolves.toBeUndefined();
  });

  test("a matching CA does not excuse a certificate for the wrong host", async () => {
    const wrongHost = makeCertificate("wronghost", "db.someoneelse.supabase.co");
    const port = await tlsPostgres(wrongHost);
    const config = hostedConfigFor(port, { RESTAURANT_DATABASE_CA: wrongHost.cert });
    await expect(connectOnce(config)).rejects.toThrow(/altnames|hostname|host/i);
  });

  test("a malformed CA is refused instead of falling back", () => {
    expect(() => restaurantPoolConfig(HOSTED_URL, { RESTAURANT_DATABASE_CA: "not a certificate" }))
      .toThrow("database_ca_invalid");
  });

  test("insecure URL flags and process flags are refused", () => {
    for (const query of ["sslmode=no-verify", "sslmode=disable", "sslmode=prefer", "sslmode=allow", "ssl=false", "ssl=no-verify"]) {
      expect(() => restaurantPoolConfig(`${HOSTED_URL}?${query}`, {})).toThrow("database_tls_insecure");
    }
    expect(() => restaurantPoolConfig(HOSTED_URL, { NODE_TLS_REJECT_UNAUTHORIZED: "0" })).toThrow("database_tls_insecure");
    expect(() => restaurantPoolConfig(HOSTED_URL, { PGOPTIONS: "-c search_path=public" })).toThrow("database_options_forbidden");
    const prevPgOptions = process.env.PGOPTIONS;
    process.env.PGOPTIONS = "-c statement_timeout=0";
    try {
      expect(() => restaurantPoolConfig(HOSTED_URL, {})).toThrow("database_options_forbidden");
    } finally {
      if (prevPgOptions === undefined) delete process.env.PGOPTIONS;
      else process.env.PGOPTIONS = prevPgOptions;
    }
    expect(restaurantPoolConfig(HOSTED_URL, {}).config.options).toBe("");
  });

  test("sslmode=require in the URL still verifies the certificate", () => {
    const { config } = restaurantPoolConfig(`${HOSTED_URL}?sslmode=require`, {});
    expect(config.ssl.rejectUnauthorized).toBe(true);
  });
});

describe("local PostgreSQL profile", () => {
  test("loopback hosts keep the non-TLS profile and connect", async () => {
    const port = await plainPostgres();
    const { config, profile } = restaurantPoolConfig(`postgresql://nac_restaurant_api:pw@127.0.0.1:${port}/nac_journey`, {});
    expect(profile).toBe("local");
    expect(config.ssl).toBe(false);
    await expect(connectOnce(config)).resolves.toBeUndefined();
  });

  test("localhost and the loopback range are local, everything else is hosted", () => {
    for (const host of ["localhost", "127.0.0.1", "127.0.1.1", "[::1]"]) {
      expect(restaurantPoolConfig(`postgresql://nac_restaurant_api:pw@${host}:54329/nac_journey`, {}).profile).toBe("local");
    }
    expect(() => restaurantPoolConfig("postgresql://nac_restaurant_api:pw@10.0.0.5:5432/postgres", {}))
      .toThrow("database_host_forbidden");
    expect(() => restaurantPoolConfig("postgresql://nac_restaurant_api:pw@127.0.0.1.evil.example:5432/postgres", {}))
      .toThrow("database_host_forbidden");
  });

  test("a local URL cannot be used to smuggle TLS options", () => {
    const { config } = restaurantPoolConfig("postgresql://nac_restaurant_api:pw@127.0.0.1:54329/nac_journey?sslmode=no-verify", {});
    expect(config.ssl).toBe(false);
  });
});

describe("staging target guard on the hosted path", () => {
  test("the production project is refused in the host, the pooler user and any letter case", () => {
    const byHost = `postgresql://nac_restaurant_api:pw@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres`;
    const byPoolerUser = `postgresql://nac_restaurant_api.${PRODUCTION_PROJECT_REF}:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`;
    const upper = byHost.replace(PRODUCTION_PROJECT_REF, PRODUCTION_PROJECT_REF.toUpperCase());
    const encodedHost = `postgresql://nac_restaurant_api:pw@db.%7a${PRODUCTION_PROJECT_REF.slice(1)}.supabase.co:5432/postgres`;
    const encodedPoolerUser = `postgresql://nac_restaurant_api.%7a${PRODUCTION_PROJECT_REF.slice(1)}:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`;
    const doubleEncodedHost = `postgresql://nac_restaurant_api:pw@db.%257a${PRODUCTION_PROJECT_REF.slice(1)}.supabase.co:5432/postgres`;
    for (const url of [byHost, byPoolerUser, upper, encodedHost, encodedPoolerUser, doubleEncodedHost]) {
      expect(assertStagingDatabaseUrl(url)).toEqual({ ok: false, reason: "production_database" });
      expect(() => restaurantPoolConfig(url, {})).toThrow("production_database");
    }
    expect(assertStagingSupabaseUrl(`https://${PRODUCTION_PROJECT_REF}.supabase.co`).reason).toBe("production_database");
    expect(assertStagingSupabaseUrl(`https://%7a${PRODUCTION_PROJECT_REF.slice(1)}.supabase.co`).reason).toBe("production_database");
    expect(assertStagingSupabaseUrl("https://stagingtestref.supabase.co").reason).toBe("supabase_project_forbidden");
    expect(assertStagingSupabaseUrl(`https://${STAGING_PROJECT_REF}.supabase.co`)).toEqual({ ok: true });
    expect(PRODUCTION_PROJECT_REF).toBe("zeyhvjuraqnlbdycgrme");
    expect(STAGING_PROJECT_REF).toBe("tilzbcxvaehcgygqdzkx");
    expect(assertStagingSupabaseUrl("https://stfwvpnmguzbrkwqvmov.supabase.co").reason).toBe("retired_staging_project");
    expect(assertStagingDatabaseUrl(
      "postgresql://nac_restaurant_api.stfwvpnmguzbrkwqvmov:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
    ).reason).toBe("retired_staging_project");
    expect(assertStagingDatabaseUrl(
      "postgresql://nac_restaurant_api:pw@db.stagingtestref.supabase.co:5432/postgres",
    ).reason).toBe("database_project_forbidden");
  });

  test("roles other than nac_restaurant_api are refused", () => {
    for (const role of ["postgres", "postgres.stagingtestref", "service_role", "supabase_admin", "authenticator"]) {
      const url = `postgresql://${role}:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`;
      expect(assertStagingDatabaseUrl(url).reason).toBe("database_role_forbidden");
      expect(() => restaurantPoolConfig(url, {})).toThrow("database_role_forbidden");
    }
  });

  test("the staging API role passes only for the staging project ref", () => {
    const url = `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}:pw@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres`;
    expect(assertStagingDatabaseUrl(url.replace(":5432/", ":6543/"))).toEqual({ ok: true });
    expect(assertStagingDatabaseUrl(url)).toEqual({ ok: true });
    expect(restaurantPoolConfig(url, {}).profile).toBe("hosted");
    expect(restaurantPoolConfig(url, {}).config.port).toBe(6543);
    expect(restaurantPoolConfig(url, {}, { session: true }).config.port).toBe(5432);
    expect(assertStagingDatabaseUrl(
      "postgresql://nac_restaurant_api.stagingtestref:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
    ).reason).toBe("database_project_forbidden");
  });
});

describe("source and build contain no TLS bypass", () => {
  const root = path.resolve(".");
  const skipDirs = new Set(["node_modules", ".git", ".netlify", "coverage"]);
  const scanned = /\.(c?js|mjs|jsx|ts|tsx|json|toml|sh|ya?ml|env|example)$/;

  function walk(target, files = []) {
    if (!fs.existsSync(target)) return files;
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      if (scanned.test(target) || path.basename(target).startsWith(".env")) files.push(target);
      return files;
    }
    for (const entry of fs.readdirSync(target)) {
      if (!skipDirs.has(entry)) walk(path.join(target, entry), files);
    }
    return files;
  }

  const thisFile = path.resolve("src/restaurant/security/hostedTls.test.js");
  const targets = ["scripts", "netlify", "src", "staging", "netlify.toml", "package.json", "vite.config.mjs", "build"]
    .flatMap((entry) => walk(path.join(root, entry)))
    .filter((file) => file !== thisFile);

  test("no file disables certificate verification", () => {
    expect(targets.length).toBeGreaterThan(100);
    const offenders = [];
    for (const file of targets) {
      const text = fs.readFileSync(file, "utf8");
      if (/rejectUnauthorized["']?\s*:\s*(false|0)\b/.test(text)) offenders.push(`${file}: rejectUnauthorized false`);
      if (/sslmode=no-verify/.test(text)) offenders.push(`${file}: sslmode=no-verify`);
      for (const line of text.split("\n")) {
        if (/NODE_TLS_REJECT_UNAUTHORIZED/.test(line) && !/NODE_TLS_REJECT_UNAUTHORIZED["')\]]*\s*===\s*["']0["']/.test(line)) {
          offenders.push(`${file}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the server builds its pool only from the verified profile", () => {
    const server = fs.readFileSync(path.resolve("scripts/local-restaurant/server.mjs"), "utf8");
    expect(server).toContain("restaurantPoolConfig(process.env.RESTAURANT_DATABASE_URL)");
    expect(server).not.toMatch(/connectionString:\s*process\.env\.RESTAURANT_DATABASE_URL/);
    expect(server).not.toMatch(/\bssl:\s*hosted\b/);
  });

  test("the hosted function enforces the staging target and refuses the TLS override", () => {
    const entry = fs.readFileSync(path.resolve("netlify/functions/restaurant.mjs"), "utf8");
    expect(entry).toContain("assertStagingCredentialPair(databaseUrl, supabaseUrl)");
    expect(entry).toContain("PRODUCTION_PROJECT_REF");
    expect(entry).toContain('setting("NODE_TLS_REJECT_UNAUTHORIZED") === "0"');
    expect(entry).toContain('setting("PGOPTIONS").trim()');
    expect(entry).toContain('process.env.RESTAURANT_CONSUMPTION = ""');
    expect(entry).toContain(`const previewHost = pinPadHostAllowed(host.split(":")[0]);
  if (previewHost) {
    process.env.RESTAURANT_CONSUMPTION = "staging";
    process.env.NAC_STAGING = "1";
  } else {
    process.env.NAC_STAGING = "";
  }`);
    const mainSite = entry.slice(entry.indexOf("function mainSiteRequest"), entry.indexOf("export default"));
    expect(mainSite.lastIndexOf('process.env.NAC_STAGING = ""')).toBe(mainSite.indexOf('process.env.NAC_STAGING = ""'));
    expect(entry).toContain('process.env.FOODICS_WRITES = "off"');
    expect(entry).toContain('process.env.GUEST_NOTIFICATIONS = "off"');
    expect(entry).toContain('process.env.PAYMENTS = "simulated"');
  });
});

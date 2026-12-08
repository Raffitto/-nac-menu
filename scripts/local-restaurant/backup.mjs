/**
 * Local loopback dump of LOCAL_DB_NAME into a new local database.
 * This is not a staging backup and it is not hosted recovery.
 * The working database is never dropped or overwritten.
 * pg_dump runs inside the Postgres container. The dump is not committed.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";

const container = process.env.LOCAL_DB_CONTAINER || execFileSync("docker", ["ps", "--format", "{{.Names}}\t{{.Ports}}"], { encoding: "utf8" })
  .split("\n")
  .find((line) => line.includes(`127.0.0.1:${process.env.LOCAL_DB_PORT}->`))
  ?.split("\t")[0];
const source = process.env.LOCAL_DB_NAME || "nac_reservations_dev";
const restore = process.env.LOCAL_RESTORE_DB || "nac_restaurant_restore_45";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const directory = new URL(`.backups/${stamp}/`, import.meta.url);

function docker(args) {
  return execFileSync("docker", ["exec", container, ...args], { encoding: "utf8" });
}

function checksum(client) {
  return client.query(`
    select
      (select count(*)::int from restaurant_sessions) as sessions,
      (select count(*)::int from restaurant_payments) as payments,
      (select coalesce(sum(amount_minor), 0)::bigint from restaurant_payments) as payment_minor,
      (select count(*)::int from restaurant_service_alerts) as alerts,
      (select count(*)::int from restaurant_events where kind = 'service_escalation') as escalations
  `).then((result) => result.rows[0]);
}

if (restore === source) {
  process.stderr.write("Refusing to restore over the working database.\n");
  process.exit(1);
}

mkdirSync(directory, { recursive: true });
const dumpPath = `/tmp/nac-backup-${stamp}.dump`;
docker(["pg_dump", "-U", "postgres", "-d", source, "-Fc", "-f", dumpPath]);
const dumpFile = fileURLToPath(new URL("database.dump", directory));
execFileSync("docker", ["cp", `${container}:${dumpPath}`, dumpFile]);

const admin = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: source,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});
await admin.connect();
const before = await checksum(admin);
const existing = (await admin.query("select 1 from pg_database where datname = $1", [restore])).rows[0];
if (existing) {
  await admin.end();
  process.stderr.write(`Restore database ${restore} already exists. It was not overwritten.\n`);
  process.exit(1);
}
await admin.query(`create database ${restore}`);
await admin.end();

docker(["pg_restore", "-U", "postgres", "-d", restore, "--no-owner", dumpPath]);
const restored = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: restore,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});
await restored.connect();
const copy = await checksum(restored);
await restored.end();

const cleanup = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: source,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});
await cleanup.connect();
await cleanup.query(`drop database ${restore}`);
const after = await checksum(cleanup);
await cleanup.end();

const same = JSON.stringify(before) === JSON.stringify(copy) && JSON.stringify(before) === JSON.stringify(after);
const manifest = {
  createdAt: new Date().toISOString(),
  source,
  restoreDatabase: restore,
  restoreDropped: true,
  workingDatabaseChanged: JSON.stringify(before) !== JSON.stringify(after),
  checksum: before,
  restoredChecksum: copy,
  dumpBytes: readFileSync(dumpFile).length,
  dumpSha256: createHash("sha256").update(readFileSync(dumpFile)).digest("hex"),
  verified: same,
};
process.stdout.write(`${JSON.stringify(manifest)}\n`);
if (!same) process.exit(1);

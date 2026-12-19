#!/usr/bin/env node
/**
 * Disposable restaurant acceptance database.
 * Refuses nac_journey and any name that is not nac_accept_<suffix>.
 * Does not delete rows inside the development database.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const action = process.argv[2];
const database = process.argv[3] || "nac_accept_m10";
const container = process.env.LOCAL_DB_CONTAINER || "nac-journey-db";

export function acceptanceDatabaseName(name) {
  if (name === "nac_journey" || name === "postgres" || name === "nac_reservations_dev") {
    throw new Error("refusing protected database");
  }
  if (!/^nac_accept_[a-z0-9_]+$/.test(String(name || ""))) {
    throw new Error("acceptance database name must be nac_accept_<suffix>");
  }
  return name;
}

function psql(db, sql) {
  execFileSync("docker", ["exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db, "-c", sql], { stdio: "inherit" });
}

function psqlFile(db, file) {
  execFileSync("docker", ["exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db], {
    input: fs.readFileSync(file),
    stdio: ["pipe", "inherit", "inherit"],
  });
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invoked) {
  const target = acceptanceDatabaseName(database);
  if (action === "drop") {
    psql("postgres", `drop database if exists ${target} with (force)`);
    console.log(`dropped ${target}`);
  } else if (action === "create") {
    execFileSync(process.execPath, [
      path.join(root, "scripts/local-restaurant/replay-migration-sequence.mjs"),
      `--database=${target}`,
      "--keep",
    ], { stdio: "inherit" });
    psqlFile(target, path.join(root, "scripts/local-restaurant/seed.sql"));
    psql(target, `insert into public.restaurant_stations (id, branch_id, code, name, active)
      values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'khobar', 'kitchen', 'Kitchen', true)
      on conflict (id) do nothing`);
    console.log(`acceptance-ready ${target}`);
  } else {
    console.error("Use: node scripts/local-restaurant/acceptance-database.mjs create|drop nac_accept_m10");
    process.exit(1);
  }
}

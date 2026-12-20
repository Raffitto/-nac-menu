#!/usr/bin/env node
/**
 * Local-only probe of the NAC OS dashboard migrations against a disposable
 * database. It does not apply dashboard-dependencies SQL, does not connect
 * to hosted Supabase, and refuses nac_journey.
 *
 * The auth.jwt() stub in baseline-helpers.sql is applied here for local
 * Docker only. A hosted plan must skip that stub.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const container = process.env.LOCAL_DB_CONTAINER || "nac-journey-db";
const database = process.argv.find((arg) => arg.startsWith("--database="))?.slice("--database=".length) || "nac_accept_combined";
const keepDatabase = process.argv.includes("--keep");
const useExisting = process.argv.includes("--existing");
if (!/^nac_accept_[a-z0-9_]+$/.test(database)) {
  console.error("Refusing database. Use nac_accept_<name>. nac_journey is never used.");
  process.exit(1);
}

const dashboardMigrations = path.join(root, "supabase/migrations");
const productionRef = "zeyhvjuraqnlbdycgrme";

function psql(db, sqlOrFile, file = false) {
  const args = ["exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db];
  try {
    if (file) {
      execFileSync("docker", args, { input: fs.readFileSync(sqlOrFile), stdio: ["pipe", "pipe", "pipe"] });
    } else {
      execFileSync("docker", [...args, "-c", sqlOrFile], { stdio: ["pipe", "pipe", "pipe"] });
    }
    return { ok: true, error: "" };
  } catch (error) {
    const stderr = error.stderr ? error.stderr.toString() : String(error.message || error);
    const line = stderr.split("\n").map((item) => item.trim()).filter(Boolean).slice(-3).join(" | ");
    return { ok: false, error: line.slice(0, 400) };
  }
}

if (!useExisting) {
  psql("postgres", `drop database if exists ${database}`);
  psql("postgres", `create database ${database}`);
  const helper = psql(database, path.join(root, "scripts/local-restaurant/baseline-helpers.sql"), true);
  console.log(`${helper.ok ? "ok" : "fail"} baseline-helpers.sql ${helper.error}`);
}
console.log("note auth.jwt stub in baseline-helpers.sql lines 5-13 is local Docker only and must not be applied on hosted Supabase");
console.log("note staging/sql/20261128-dashboard-dependencies.sql is not applied");

const platform = psql(database, `
  create schema if not exists extensions;
  create schema if not exists storage;
  create table if not exists auth.users (id uuid primary key, email text);
  alter table auth.users add column if not exists email text;
  create or replace function auth.uid() returns uuid language sql stable as $fn$ select null::uuid $fn$;
  create table if not exists storage.buckets (
    id text primary key,
    name text,
    public boolean,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text,
    name text,
    owner uuid,
    owner_id text
  );
`);
console.log(`${platform.ok ? "ok" : "fail"} platform-stubs auth.users storage.buckets extensions ${platform.error}`);

const summary = { ok: 0, skipped: 0, failed: 0 };
const prelude = [
  "supabase/menu_schema.sql",
  "supabase/menu_branch_scope.sql",
  "supabase/menu_item_placement_group.sql",
  "scripts/local-restaurant/phase629-menu-events.sql",
  "scripts/local-restaurant/phase630-menu-events-branch.sql",
  "scripts/local-restaurant/phase631-menu-analytics-scope.sql",
  "supabase/analytics_visibility_business_day_upgrade.sql",
  "supabase/session_analytics_rollup.sql",
  "supabase/google_review_snapshots.sql",
  "supabase/foodics_import_schema.sql",
  "supabase/unified_restaurant_intelligence.sql",
];
for (const rel of prelude) {
  const result = psql(database, path.join(root, rel), true);
  if (result.ok) summary.ok += 1;
  else summary.failed += 1;
  console.log(`${result.ok ? "ok" : "fail"} ${rel} ${result.error}`);
}

const files = fs.readdirSync(dashboardMigrations).filter((name) => name.endsWith(".sql")).sort();
const datedHotfix = new Set([
  "20260808210000_hide_khobar_seasonal_until_sunday.sql",
  "20260807161000_correct_seasonal_selections_to_khobar.sql",
]);
for (const name of files) {
  const full = path.join(dashboardMigrations, name);
  const text = fs.readFileSync(full, "utf8");
  if (text.includes(productionRef) || /cron\.schedule/i.test(text) || datedHotfix.has(name)) {
    summary.skipped += 1;
    console.log(`skip ${name} ${datedHotfix.has(name) ? "past-dated-hotfix" : "hosted-only"}`);
    continue;
  }
  const result = psql(database, full, true);
  if (result.ok) {
    summary.ok += 1;
    console.log(`ok ${name}`);
  } else {
    summary.failed += 1;
    console.log(`fail ${name} ${result.error}`);
  }
}
const finalGuard = psql(database, path.join(root, "scripts/local-restaurant/phase632-menu-analytics-final.sql"), true);
if (finalGuard.ok) summary.ok += 1;
else summary.failed += 1;
console.log(`${finalGuard.ok ? "ok" : "fail"} scripts/local-restaurant/phase632-menu-analytics-final.sql ${finalGuard.error}`);
const rehash = psql(database, path.join(root, "scripts/local-restaurant/phase633-session-id-rehash.sql"), true);
if (rehash.ok) summary.ok += 1;
else summary.failed += 1;
console.log(`${rehash.ok ? "ok" : "fail"} scripts/local-restaurant/phase633-session-id-rehash.sql ${rehash.error}`);
for (const rel of [
  "scripts/local-restaurant/phase634-dashboard-aggregates-scope.sql",
  "scripts/local-restaurant/phase635-session-pseudonym.sql",
  "scripts/local-restaurant/phase636-unplaced-menu-items.sql",
  "scripts/local-restaurant/phase637-review-event-pseudonym.sql",
  "scripts/local-restaurant/phase638-review-events-table.sql",
  "scripts/local-restaurant/phase639-review-insert-branch.sql",
  "scripts/local-restaurant/phase640-guest-menu-insert.sql",
  "scripts/local-restaurant/phase641-catalogue-branch-policy.sql",
  "scripts/local-restaurant/phase642-guest-metadata-allowlist.sql",
  "scripts/local-restaurant/phase643-guest-catalogue-branch.sql",
  "scripts/local-restaurant/phase644-branch-identity-scope.sql",
  "scripts/local-restaurant/phase645-menu-grant-lock.sql",
  "scripts/local-restaurant/phase646-review-event-types.sql",
]) {
  const step = psql(database, path.join(root, rel), true);
  if (step.ok) summary.ok += 1;
  else summary.failed += 1;
  console.log(`${step.ok ? "ok" : "fail"} ${rel} ${step.error}`);
}
console.log(`combined-probe ok=${summary.ok} skipped=${summary.skipped} failed=${summary.failed}`);
if (!keepDatabase) {
  psql("postgres", `drop database if exists ${database} with (force)`);
  console.log(`dropped ${database}`);
}

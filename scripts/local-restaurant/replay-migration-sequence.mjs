#!/usr/bin/env node
/**
 * Replay the local restaurant sequence on a disposable database.
 * Baseline is the restaurant foundation plus the files named by migrate.sh.
 * The database nac_journey is never used.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const baselineRoot = process.env.LOCAL_RESTAURANT_MIGRATIONS
  || "/Users/raffiazarian/Desktop/nac-reservations-persistence/supabase/migrations";
const container = process.env.LOCAL_DB_CONTAINER || "nac-journey-db";
const requestedDatabase = process.argv.find((arg) => arg.startsWith("--database="))?.slice("--database=".length) || "nac_migration_72";
const keepDatabase = process.argv.includes("--keep");
if (!/^nac_(migration_72|accept_[a-z0-9_]+)$/.test(requestedDatabase) || requestedDatabase === "nac_journey") {
  console.error("Refusing database. Use nac_migration_72 or nac_accept_<name>. nac_journey is never used.");
  process.exit(1);
}
const database = requestedDatabase;
const foundation = [
  "20261109183000_restaurant_service_foundation.sql",
  "20261109193000_restaurant_service_permissions.sql",
  "20261109201000_restaurant_service_turnover.sql",
];
const migrateList = [
  "20261109210000_restaurant_order_modifiers.sql",
  "20261109211000_restaurant_dev_access.sql",
  "20261109220000_restaurant_bill_adjustments.sql",
  "20261109223000_restaurant_unpaid_checks.sql",
  "20261109224000_restaurant_kitchen_items.sql",
  "20261109225000_restaurant_waitlist_visits.sql",
  "20261109230000_restaurant_passkeys.sql",
  "20261109231000_restaurant_guest_access.sql",
  "20261110120000_restaurant_owner_controls.sql",
  "20261110133000_restaurant_pilot_mode.sql",
  "20261110150000_restaurant_reservation_changes.sql",
  "20261110180000_restaurant_price_snapshots.sql",
  "20261110190000_restaurant_route_unassigned.sql",
  "20261110200000_restaurant_cashier_controls.sql",
  "20261110210000_restaurant_settlement_payments.sql",
];

function psql(db, sqlOrFile, file = false) {
  const args = ["exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db];
  if (file) {
    execFileSync("docker", args, { input: fs.readFileSync(sqlOrFile), stdio: ["pipe", "inherit", "inherit"] });
    return;
  }
  execFileSync("docker", [...args, "-c", sqlOrFile], { stdio: "inherit" });
}

function query(db, sql) {
  return execFileSync("docker", [
    "exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db, "-tA", "-c", sql,
  ], { encoding: "utf8" }).trim();
}

if (!fs.existsSync(baselineRoot)) {
  console.error(`Baseline directory is missing: ${baselineRoot}`);
  process.exit(1);
}

psql("postgres", `drop database if exists ${database}`);
  psql("postgres", `create database ${database}`);
  try {
    console.log("prerequisite scripts/local-restaurant/baseline-helpers.sql");
    psql(database, path.join(root, "scripts/local-restaurant/baseline-helpers.sql"), true);
    for (const name of [...foundation, ...migrateList]) {
    const file = path.join(baselineRoot, name);
    console.log(`baseline ${name}`);
    psql(database, file, true);
  }
  const order = JSON.parse(fs.readFileSync(path.join(root, "staging/restaurant-migrations/order.json"), "utf8"));
  if (!Array.isArray(order.steps) || order.steps.length < 39) throw new Error(`expected at least 39 steps, found ${order.steps?.length}`);
  for (const step of order.steps) {
    if (step.order === 1) continue;
    console.log(`step ${step.order} ${path.basename(step.source)}`);
    psql(database, path.join(root, step.source), true);
  }
  console.log("idempotent step 4, step 6, step 12");
  for (const source of [
    "scripts/local-restaurant/discountRequest.sql",
    "scripts/local-restaurant/guestArrival.sql",
    "scripts/local-restaurant/phase3.sql",
  ]) {
    psql(database, path.join(root, source), true);
  }
  const column = query(database, "select count(*) from information_schema.columns where table_name = 'restaurant_guest_checkouts' and column_name = 'join_code_expires_at'");
  const role = query(database, "select rolsuper::text || ',' || rolbypassrls::text from pg_roles where rolname = 'nac_restaurant_api'");
  const rls = query(database, "select relrowsecurity::text from pg_class where relname = 'restaurant_guest_checkouts'");
  const drawer = query(database, "select pg_get_functiondef('public.restaurant_record_drawer_entry(text,text,integer,text,uuid,text,text,text)'::regprocedure)");
  if (column !== "1") throw new Error("join_code_expires_at missing");
  if (role !== "false,false") throw new Error(`api role privileges ${role}`);
  if (rls !== "true") throw new Error("guest checkout RLS is off");
  if (drawer.includes("limit 1") && drawer.includes("branch_id <> '*'")) throw new Error("drawer still orders grants");
  if (!drawer.includes("branch_required")) throw new Error("drawer branch check missing");
  if (!drawer.includes("idempotency_conflict")) throw new Error("refund replay key missing");
  if (!drawer.includes("idempotency_key_required")) throw new Error("drawer key is optional");
  const payment = query(database, "select pg_get_functiondef('public.restaurant_record_simulated_payment(text,text,integer,text)'::regprocedure)");
  if (!payment.includes("idempotency_key_required") || !payment.includes("shift_not_open")) throw new Error("payment function is stale");
  const grant = query(database, "select pg_get_functiondef('public.restaurant_ensure_service_grant(text,text,text)'::regprocedure)");
  if (!grant.includes("service_grant_forbidden")) throw new Error("service grant function is stale");
  const passkeys = query(database, "select relrowsecurity::text from pg_class where relname = 'restaurant_passkeys'");
  if (passkeys !== "true") throw new Error("passkey RLS is off");
  const scope = query(database, "select has_table_privilege('nac_restaurant_api', 'public.menu_staff_scope', 'select')");
  const menuFn = query(database, "select has_function_privilege('nac_restaurant_api', 'public.nac_menu_staff_branch()', 'execute')");
  const businessDate = query(database, "select has_function_privilege('nac_restaurant_api', 'public.restaurant_business_date(text)', 'execute')");
  if (scope !== "f") throw new Error(`api role can read menu staff scope (${scope})`);
  if (menuFn !== "f") throw new Error(`api role can execute a menu helper (${menuFn})`);
  if (businessDate !== "t") throw new Error(`api role lost the restaurant business date (${businessDate})`);
  const anon = query(database, "select count(*) from pg_roles where rolname = 'anon'");
  if (anon === "1") {
    const anonExec = query(database, "select has_function_privilege('anon', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute')");
    if (anonExec !== "f") throw new Error(`anon can execute a restaurant payment (${anonExec})`);
  }
  const authenticated = query(database, "select count(*) from pg_roles where rolname = 'authenticated'");
  if (authenticated === "1") {
    const authExec = query(database, "select has_function_privilege('authenticated', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute')");
    if (authExec !== "f") throw new Error(`authenticated can execute a restaurant payment (${authExec})`);
  }
  console.log("replay-ok");
} finally {
  if (!keepDatabase) psql("postgres", `drop database if exists ${database} with (force)`);
  else console.log(`kept ${database}`);
}

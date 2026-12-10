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
const throughArg = process.argv.find((arg) => arg.startsWith("--through="))?.slice("--through=".length);
const throughStep = throughArg ? Number(throughArg) : 0;
if (throughArg && (!Number.isInteger(throughStep) || throughStep < 2 || throughStep > 65)) {
  console.error("Refusing --through. Use an integer from 2 to 65. This replay is local Docker only.");
  process.exit(1);
}
if (!/^nac_(migration_72|accept_[a-z0-9_]+)$/.test(requestedDatabase) || requestedDatabase === "nac_journey") {
  console.error("Refusing database. Use nac_migration_72 or nac_accept_<name>. nac_journey is never used.");
  process.exit(1);
}
const database = requestedDatabase;
for (const name of ["RESTAURANT_DATABASE_URL", "DATABASE_URL", "SUPABASE_DB_URL", "STAGING_DATABASE_URL"]) {
  const value = String(process.env[name] || "");
  if (/supabase\.(co|com)|zeyhvjuraqnlbdycgrme|stfwvpnmguzbrkwqvmov/i.test(value)) {
    console.error(`Refusing hosted target in ${name}. This replay is local Docker only.`);
    process.exit(1);
  }
}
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
  if (!Array.isArray(order.steps) || order.steps.length !== 65) throw new Error(`expected 65 steps, found ${order.steps?.length}`);
  if (
    !order.steps[39]?.source?.includes("phase621-unrouted-cancel.sql")
    || !order.steps[40]?.source?.includes("phase622-khobar-bar.sql")
    || !order.steps[41]?.source?.includes("phase623-ingredient-mapping-proposals.sql")
    || !order.steps[42]?.source?.includes("phase624-affogato-handoff.sql")
    || !order.steps[43]?.source?.includes("phase625-recall-rpc.sql")
    || !order.steps[44]?.source?.includes("phase626-status-transition-guards.sql")
    || !order.steps[45]?.source?.includes("phase627-definer-execute.sql")
    || !order.steps[46]?.source?.includes("phase628-shared-execute.sql")
    || !order.steps[47]?.source?.includes("phase629-menu-events.sql")
    || !order.steps[48]?.source?.includes("phase630-menu-events-branch.sql")
    || !order.steps[49]?.source?.includes("phase631-menu-analytics-scope.sql")
    || !order.steps[50]?.source?.includes("phase632-menu-analytics-final.sql")
    || !order.steps[51]?.source?.includes("phase633-session-id-rehash.sql")
    || !order.steps[52]?.source?.includes("phase634-dashboard-aggregates-scope.sql")
    || !order.steps[53]?.source?.includes("phase635-session-pseudonym.sql")
    || !order.steps[54]?.source?.includes("phase636-unplaced-menu-items.sql")
    || !order.steps[55]?.source?.includes("phase637-review-event-pseudonym.sql")
    || !order.steps[56]?.source?.includes("phase638-review-events-table.sql")
    || !order.steps[57]?.source?.includes("phase639-review-insert-branch.sql")
    || !order.steps[58]?.source?.includes("phase640-guest-menu-insert.sql")
    || !order.steps[59]?.source?.includes("phase641-catalogue-branch-policy.sql")
    || !order.steps[60]?.source?.includes("phase642-guest-metadata-allowlist.sql")
    || !order.steps[61]?.source?.includes("phase643-guest-catalogue-branch.sql")
    || !order.steps[62]?.source?.includes("phase644-branch-identity-scope.sql")
    || !order.steps[63]?.source?.includes("phase645-menu-grant-lock.sql")
    || !order.steps[64]?.source?.includes("phase646-review-event-types.sql")
  ) {
    throw new Error("steps 40-65 out of order in staging/restaurant-migrations/order.json");
  }
  for (const step of order.steps) {
    if (step.order === 1) continue;
    if (throughStep && step.order > throughStep) continue;
    console.log(`step ${step.order} ${path.basename(step.source)}`);
    psql(database, path.join(root, step.source), true);
  }
  if (throughStep && throughStep < order.steps.length) {
    console.log(`replay-through-${throughStep}-ok`);
  } else {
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
  const minParty = query(database, "select count(*) from information_schema.columns where table_name = 'restaurant_tables' and column_name = 'min_party_size'");
  if (minParty !== "1") throw new Error("min_party_size missing");
  const updateResFn = query(database, "select pg_get_functiondef('public.restaurant_update_reservation(uuid,integer,integer,date,text)'::regprocedure)");
  if (!updateResFn.includes("restaurant-covers:")) throw new Error("restaurant_update_reservation cover-cap lock missing");
  const setItemFn = query(database, "select pg_get_functiondef('public.restaurant_set_item_status(uuid,text)'::regprocedure)");
  if (!setItemFn.includes("nac_normalize_branch_id")) throw new Error("phase622 did not supersede phase621 on restaurant_set_item_status");
  const statusUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'status', 'update')");
  const statusAtUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'status_at', 'update')");
  const collectedUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'collected_at', 'update')");
  const collectedByUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'collected_by', 'update')");
  const deliveredUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'delivered_at', 'update')");
  const deliveredByUpdatePriv = query(database, "select has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'delivered_by', 'update')");
  if (
    statusUpdatePriv !== "f"
    || statusAtUpdatePriv !== "f"
    || collectedUpdatePriv !== "f"
    || collectedByUpdatePriv !== "f"
    || deliveredUpdatePriv !== "f"
    || deliveredByUpdatePriv !== "f"
  ) {
    throw new Error(`api role retained direct order_item column update (${statusUpdatePriv},${statusAtUpdatePriv},${collectedUpdatePriv},${collectedByUpdatePriv},${deliveredUpdatePriv},${deliveredByUpdatePriv})`);
  }
  const setOrderFn = query(database, "select pg_get_functiondef('public.restaurant_set_order_status(text,text)'::regprocedure)");
  if (/p_status\s+not\s+in\s*\([^)]*'queued'/.test(setOrderFn)) {
    throw new Error("restaurant_set_order_status still permits queued");
  }
  if (!setOrderFn.includes("transition_not_allowed") || !setOrderFn.includes("bill_finalized") || !setOrderFn.includes("session_not_open")) {
    throw new Error("phase626 status transition guards missing from restaurant_set_order_status");
  }
  const setStationFn = query(database, "select pg_get_functiondef('public.restaurant_set_station_status(text,text,text)'::regprocedure)");
  if (!setStationFn.includes("transition_not_allowed") || !setStationFn.includes("bill_finalized")) {
    throw new Error("phase626 status transition guards missing from restaurant_set_station_status");
  }
  const setItemGuardedFn = query(database, "select pg_get_functiondef('public.restaurant_set_item_status(uuid,text)'::regprocedure)");
  if (!setItemGuardedFn.includes("transition_not_allowed") || !setItemGuardedFn.includes("bill_finalized") || !setItemGuardedFn.includes("session_not_open")) {
    throw new Error("phase626 status transition guards missing from restaurant_set_item_status");
  }
  const advPrepFn = query(database, "select pg_get_functiondef('public.restaurant_advance_preparation(uuid,text)'::regprocedure)");
  if (!advPrepFn.includes("transition_not_allowed") || !advPrepFn.includes("bill_finalized")) {
    throw new Error("phase626 status transition guards missing from restaurant_advance_preparation");
  }
  const recallPub = query(database, "select has_function_privilege('public', 'public.restaurant_recall_order_item(uuid)', 'execute')");
  const recallApi = query(database, "select has_function_privilege('nac_restaurant_api', 'public.restaurant_recall_order_item(uuid)', 'execute')");
  if (recallPub !== "f" || recallApi !== "t") throw new Error(`recall RPC grants unexpected (pub=${recallPub}, api=${recallApi})`);
  for (const fnSig of [
    "public.restaurant_recall_order_item(uuid)",
    "public.restaurant_collect_order_item(uuid)",
    "public.restaurant_deliver_order_item(uuid)",
    "public.restaurant_set_station_status(text,text,text)",
    "public.restaurant_set_item_status(uuid,text)",
    "public.restaurant_set_order_status(text,text)",
    "public.restaurant_confirm_affogato_handoff(uuid,text)",
  ]) {
    if (query(database, `select has_function_privilege('public', '${fnSig}', 'execute')`) !== "f") {
      throw new Error(`public can execute ${fnSig}`);
    }
    if (query(database, `select has_function_privilege('nac_restaurant_api', '${fnSig}', 'execute')`) !== "t") {
      throw new Error(`nac_restaurant_api cannot execute ${fnSig}`);
    }
    if (anon === "1" && query(database, `select has_function_privilege('anon', '${fnSig}', 'execute')`) !== "f") {
      throw new Error(`anon can execute ${fnSig}`);
    }
    if (authenticated === "1" && query(database, `select has_function_privilege('authenticated', '${fnSig}', 'execute')`) !== "f") {
      throw new Error(`authenticated can execute ${fnSig}`);
    }
  }
  const propRls = query(database, "select relrowsecurity::text from pg_class where relname = 'inventory_ingredient_mapping_proposals'");
  const auditRls = query(database, "select relrowsecurity::text from pg_class where relname = 'inventory_ingredient_mapping_audit'");
  if (propRls !== "true" || auditRls !== "true") throw new Error(`phase623 RLS off (${propRls},${auditRls})`);
  if (query(database, "select has_table_privilege('nac_restaurant_api', 'public.inventory_ingredient_mapping_proposals', 'select')") !== "f") {
    throw new Error("api role can read inventory_ingredient_mapping_proposals");
  }
  const authEmail = query(database, "select has_function_privilege('nac_restaurant_api', 'public.nac_auth_email()', 'execute')");
  if (authEmail !== "t") throw new Error("api role lost nac_auth_email");
  const normalize = query(database, "select has_function_privilege('nac_restaurant_api', 'public.nac_normalize_branch_id(text)', 'execute')");
  if (normalize !== "t") throw new Error("api role lost nac_normalize_branch_id");
  for (const menuFn of [
    "public.nac_menu_staff_branch()",
    "public.nac_menu_staff_all_branches()",
    "public.nac_menu_can_edit_branch(text)",
  ]) {
    if (query(database, `select has_function_privilege('public', '${menuFn}', 'execute')`) !== "f") {
      throw new Error(`public can execute ${menuFn}`);
    }
    if (anon === "1" && query(database, `select has_function_privilege('anon', '${menuFn}', 'execute')`) !== "f") {
      throw new Error(`anon can execute ${menuFn}`);
    }
    if (authenticated === "1" && query(database, `select has_function_privilege('authenticated', '${menuFn}', 'execute')`) !== "t") {
      throw new Error(`authenticated lost shared menu helper ${menuFn}`);
    }
  }
  const widened = query(database, `
    select count(*) from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname not like 'restaurant_%'
      and p.proname <> 'nac_auth_email'
      and (
        has_function_privilege('public', p.oid, 'execute')
        or has_function_privilege('nac_restaurant_api', p.oid, 'execute')
      )
  `);
  if (widened !== "0") throw new Error(`security-definer execute still widened (${widened})`);
  console.log("replay-ok");
  }
} finally {
  if (!keepDatabase) psql("postgres", `drop database if exists ${database} with (force)`);
  else console.log(`kept ${database}`);
}

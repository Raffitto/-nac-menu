#!/usr/bin/env node
/**
 * Disposable staging database procedure.
 * Refuses the development database and any hosted connection string.
 * Does not deploy, and does not contact Foodics or Supabase.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");

export function assertStagingDatabaseName(name) {
  const value = String(name || "");
  if (["nac_journey", "postgres", "nac_reservations_dev"].includes(value)) {
    throw new Error("refusing protected database");
  }
  if (!/^nac_accept_staging_[a-z0-9_]+$/.test(value)) {
    throw new Error("staging database name must be nac_accept_staging_<suffix>");
  }
  return value;
}

export function assertLocalStagingTarget(connection) {
  const value = String(connection || "");
  if (/supabase\.co|amazonaws\.com|neon\.tech/i.test(value)) {
    throw new Error("refusing hosted database target");
  }
  return value;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invoked) {
  const name = assertStagingDatabaseName(process.argv[2] || "nac_accept_staging_local");
  assertLocalStagingTarget(process.env.STAGING_DATABASE_URL || "");
  const container = process.env.LOCAL_DB_CONTAINER || "nac-accept-pg17";
  const version = execFileSync("docker", [
    "exec", container, "psql", "-U", "postgres", "-tA", "-c", "show server_version_num",
  ], { encoding: "utf8" }).trim();
  if (Number(version) < 170000) throw new Error(`PostgreSQL 17 is required, found ${version}`);
  const allowlist = path.join(root, "scripts/local-restaurant/phase619-api-allowlist.sql");
  if (!fs.readFileSync(allowlist, "utf8").includes("nac_restaurant_api")) {
    throw new Error("allowlist missing");
  }
  console.log(JSON.stringify({
    database: name,
    postgresMajor: 17,
    procedure: [
      "Start disposable PostgreSQL 17. Do not point it at hosted Supabase.",
      "Apply scripts/local-restaurant/baseline-helpers.sql.",
      "Apply the restaurant baseline, then staging/restaurant-migrations/order.json, skipping step 1.",
      "Apply the reviewed Work M14/M15 SQL files from the verified handoff, synthetic data only.",
      "Apply staging/restaurant-migrations/order.json through phase642-guest-metadata-allowlist.sql. The sequence has 61 steps. Pinned to 096c7a340ff3f9c905eb97dc45a0be6102827101, the successor of 868889304f75dbb9f6e4c72d732688a895009be4. phase619-api-allowlist.sql is not the last privilege step. phase627-definer-execute.sql is not the last step. The application pooler port is 5432 with rejectUnauthorized true and the Supabase Root 2021 CA. A staging backup is a logical dump of tilzbcxvaehcgygqdzkx only. Restore verification is pg_restore --list on that dump. scripts/local-restaurant/backup.mjs is a local loopback restore and is not hosted recovery. Do not apply supabase/analytics_dashboard_setup.sql, supabase/analytics_visibility_business_day_upgrade.sql, supabase/session_analytics_optimization.sql, supabase/session_analytics_rollup.sql, supabase/intelligence_query_optimization.sql, supabase/unified_restaurant_intelligence.sql, or supabase/security_hardening_2026_05_23.sql after the sequence. Stop if Khobar can read Jeddah through menu_item_visibility_stats, review_portal_staff, or a dashboard RPC, if anon or authenticated can execute refresh_menu_events_daily_rollup, or if a review insert stores a raw menu session id. Existing hosted review_events rows are not rewritten. Activation is owner-only.",
      "Confirm nac_restaurant_api cannot select non-restaurant tables or execute unrelated security-definer functions.",
      "Confirm anon and authenticated cannot execute restaurant functions or the menu security-definer helpers.",
      "Leave restaurant_owner_settings empty so pilot, guest ordering, and guest payments stay off.",
    ],
    foodicsWrites: false,
    realPayments: false,
    guestNotifications: false,
  }, null, 2));
}

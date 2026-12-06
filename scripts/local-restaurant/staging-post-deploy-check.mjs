#!/usr/bin/env node
/**
 * Checklist for the staging restaurant function after a deploy.
 * Prints names, hosts, ports, and pass/fail only.
 * Does not print a URL, password, anon key, or certificate body.
 * Running this locally does not verify the hosted Netlify function.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { restaurantPoolConfig } from "./databaseTls.mjs";

const EXPECTED_HOST = "aws-1-ap-southeast-2.pooler.supabase.com";
const EXPECTED_PORT = 5432;
const EXPECTED_USER = "nac_restaurant_api.tilzbcxvaehcgygqdzkx";
const EXPECTED_API = "tilzbcxvaehcgygqdzkx.supabase.co";

function flag(name, ok) {
  console.log(`${ok ? "ok" : "fail"} ${name}`);
  return ok;
}

function caSubject(env) {
  const inline = String(env.RESTAURANT_DATABASE_CA || "").replace(/\\n/g, "\n");
  const file = String(env.RESTAURANT_DATABASE_CA_FILE || "").trim();
  const pem = inline || (file && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  if (!pem.includes("BEGIN CERTIFICATE")) return "";
  try {
    return execFileSync("openssl", ["x509", "-noout", "-subject"], { input: pem, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  } catch {
    return "";
  }
}

export function stagingPostDeployChecklist(env = process.env) {
  const checks = [];
  let config = null;
  try {
    config = restaurantPoolConfig(env.RESTAURANT_DATABASE_URL, env).config;
  } catch (error) {
    checks.push(["database_url", false, error.reason || error.name]);
  }
  if (config) {
    checks.push(["pooler_host", config.host === EXPECTED_HOST]);
    checks.push(["session_port_5432", Number(config.port) === EXPECTED_PORT]);
    checks.push(["pooler_user", config.user === EXPECTED_USER]);
    checks.push(["database_name", config.database === "postgres"]);
    checks.push(["reject_unauthorized", config.ssl && config.ssl.rejectUnauthorized === true]);
  }
  const api = String(env.SUPABASE_URL || "");
  checks.push(["supabase_url_host", api.startsWith("https://") && api.includes(EXPECTED_API) && !api.includes("zeyhvjuraqnlbdycgrme")]);
  checks.push(["anon_key_present", Boolean(String(env.SUPABASE_ANON_KEY || "").trim())]);
  checks.push(["react_anon_key_present", Boolean(String(env.REACT_APP_SUPABASE_ANON_KEY || "").trim())]);
  const subject = caSubject(env);
  checks.push(["ca_subject", subject.includes("Supabase Root 2021 CA") && !subject.includes("Intermediate")]);
  checks.push(["foodics_writes_off", env.FOODICS_WRITES === "off"]);
  checks.push(["guest_notifications_off", env.GUEST_NOTIFICATIONS === "off"]);
  checks.push(["payments_simulated", env.PAYMENTS === "simulated"]);
  return checks;
}

const direct = process.argv[1] && process.argv[1].endsWith("staging-post-deploy-check.mjs");
if (direct) {
  const checks = stagingPostDeployChecklist();
  let failed = 0;
  for (const [name, ok] of checks) {
    if (!flag(name, ok)) failed += 1;
  }
  console.log("hosted_netlify_function_verified false");
  console.log(failed ? "checklist_fail" : "checklist_ok");
  process.exit(failed ? 1 : 0);
}

/**
 * Adds staging cashier and kitchen PINs for King.
 * Writes the PIN file and the hub note only. Never prints a PIN.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { restaurantPoolConfig } from "./databaseTls.mjs";
import { enrollStaffPin } from "./servicePinAuth.mjs";

const ENV_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "restaurant.env");
const OUT_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "staging-pin-logins.txt");
const NOTE_PATH = "/Users/raffiazarian/Documents/NAC-OS-SHARED/handoffs/cursor/king-staging-pin.md";
const ROLES = [
  ["cashier", "staging-king-cashier"],
  ["kitchen", "staging-king-kitchen"],
  ["manager", "staging-king-manager"],
];

function loadEnv(file) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index);
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
}

function fiveDigit(used) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const pin = String(Math.floor(Math.random() * 100000)).padStart(5, "0");
    if (!used.has(pin)) return pin;
  }
  throw new Error("pin_generation_failed");
}

async function manager(client) {
  const duties = await client.query(
    "select distinct email from restaurant_staff_duties where branch_id = 'khobar' and duty = 'manager'",
  );
  for (const row of duties.rows) {
    await client.query("select set_config('request.jwt.claim.email', $1, true)", [row.email]);
    const allowed = await client.query(
      `select exists (
        select 1 from restaurant_staff_grants g
        where lower(g.email) = public.nac_auth_email()
          and g.branch_id = 'khobar'
          and g.role in ('manager', 'administrator')
          and g.revoked_at is null
      ) as ok`,
    );
    if (allowed.rows[0].ok) return true;
  }
  return false;
}

async function main() {
  loadEnv(ENV_PATH);
  const url = process.env.RESTAURANT_DATABASE_URL || "";
  if (!url.includes("tilzbcxvaehcgygqdzkx") || url.includes("zeyhvjuraqnlbdycgrme")) {
    throw new Error("database_target_rejected");
  }
  const current = fs.readFileSync(OUT_PATH, "utf8");
  const used = new Set(current.match(/\b\d{5}\b/g) || []);
  const { config } = restaurantPoolConfig(url);
  const pool = new pg.Pool({ ...config, max: 1 });
  const client = await pool.connect();
  const created = [];
  try {
    await client.query("begin");
    await client.query("select set_config('nac.branch', 'khobar', true)");
    await client.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), ''), true)");
    const canGrant = await manager(client);
    for (const [role, employeeId] of [["waiter", "staging-king"], ...ROLES]) {
      if (role !== "waiter" && !current.includes(`employee ${employeeId}`)) {
        const pin = fiveDigit(used);
        used.add(pin);
        await enrollStaffPin((sql, params) => client.query(sql, params), {
          employeeId, branchId: "khobar", role, pin,
        });
        created.push({ role, employeeId, pin });
      }
      if (canGrant) {
        await client.query("select public.restaurant_ensure_service_grant($1, 'khobar', $2)", [
          employeeId,
          role === "waiter" ? "waiter" : role,
        ]);
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw new Error(`sql_${error?.code || "failed"}`);
  } finally {
    client.release();
    await pool.end();
  }
  if (created.length) {
    const lines = created.map((row) => `${row.role}  employee ${row.employeeId}  pin ${row.pin}`).join("\n") + "\n";
    fs.appendFileSync(OUT_PATH, lines);
    fs.chmodSync(OUT_PATH, 0o600);
    fs.appendFileSync(NOTE_PATH, [
      "",
      "Additional staging logins for King. Not production.",
      ...created.map((row) => `${row.role}: employee ${row.employeeId}. PIN: ${row.pin}`),
      "",
    ].join("\n"));
  }
  process.stdout.write(`enrolled ${created.length}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message || "enroll_failed"}\n`);
  process.exit(1);
});

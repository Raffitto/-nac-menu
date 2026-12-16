import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { restaurantPoolConfig } from "./databaseTls.mjs";
import { enrollStaffPin } from "./servicePinAuth.mjs";

const ENV_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "restaurant.env");
const OUT_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "staging-pin-logins.txt");
const NOTE_PATH = "/Users/raffiazarian/Documents/NAC-OS-SHARED/handoffs/cursor/king-staging-pin.md";

function loadEnv(file) {
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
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

async function main() {
  if (!fs.existsSync(OUT_PATH)) throw new Error("pin_file_missing");
  const current = fs.readFileSync(OUT_PATH, "utf8");
  if (current.includes("employee staging-king")) {
    process.stdout.write(`exists ${OUT_PATH}\n`);
    return;
  }
  loadEnv(ENV_PATH);
  const url = process.env.RESTAURANT_DATABASE_URL || "";
  if (!url.includes("tilzbcxvaehcgygqdzkx") || url.includes("zeyhvjuraqnlbdycgrme")) {
    throw new Error("database_target_rejected");
  }
  const used = new Set(current.match(/\b\d{5}\b/g) || []);
  const pin = fiveDigit(used);
  const { config } = restaurantPoolConfig(url);
  const pool = new pg.Pool({ ...config, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('nac.branch', 'khobar', true)");
    await client.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), ''), true)");
    await enrollStaffPin((sql, params) => client.query(sql, params), {
      employeeId: "staging-king",
      branchId: "khobar",
      role: "waiter",
      pin,
    });
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw new Error(String(error?.code || error?.message || "enroll_failed").replace(/\d{5,}/g, "#####"));
  } finally {
    client.release();
    await pool.end();
  }
  fs.appendFileSync(OUT_PATH, "waiter  employee staging-king  pin " + pin + "\n");
  fs.chmodSync(OUT_PATH, 0o600);
  const note = [
    "# King staging PIN",
    "",
    "Staging only. Branch Khobar. Role waiter. Employee staging-king.",
    "This PIN is not a production login.",
    "",
    "PIN: " + pin,
    "",
    "Open the preview with ?view=restaurant. The pad is the first screen.",
    "",
  ].join("\n");
  fs.writeFileSync(NOTE_PATH, note, { mode: 0o644 });
  process.stdout.write(`wrote ${OUT_PATH}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message || "enroll_failed"}\n`);
  process.exit(1);
});

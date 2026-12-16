import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { restaurantPoolConfig } from "./databaseTls.mjs";
import { enrollStaffPin, registerServiceDevice } from "./servicePinAuth.mjs";

const ENV_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "restaurant.env");
const OUT_PATH = path.join(process.env.HOME || "", ".nac-os-staging", "staging-pin-logins.txt");
const ROLES = ["reception", "waiter", "kitchen", "bar", "cashier", "manager"];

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

function fiveDigit() {
  return String(Math.floor(Math.random() * 100000)).padStart(5, "0");
}

async function main() {
  if (fs.existsSync(OUT_PATH)) {
    process.stdout.write(`exists ${OUT_PATH}\n`);
    return;
  }
  loadEnv(ENV_PATH);
  const url = process.env.RESTAURANT_DATABASE_URL || "";
  if (!url.includes("tilzbcxvaehcgygqdzkx") || url.includes("zeyhvjuraqnlbdycgrme")) {
    throw new Error("database_target_rejected");
  }
  const { config } = restaurantPoolConfig(url);
  const pool = new pg.Pool({ ...config, max: 1 });
  const client = await pool.connect();
  const pins = new Set();
  while (pins.size < ROLES.length) pins.add(fiveDigit());
  const chosen = [...pins];
  let deviceSecret = "";
  try {
    await client.query("begin");
    await client.query("select set_config('nac.branch', 'khobar', true)");
    await client.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), ''), true)");
    const query = (sql, params) => client.query(sql, params);
    const device = await registerServiceDevice(query, { branchId: "khobar", label: "Staging shared iPad" });
    deviceSecret = device.deviceSecret;
    for (let index = 0; index < ROLES.length; index += 1) {
      await enrollStaffPin(query, {
        employeeId: `staging-${ROLES[index]}`,
        branchId: "khobar",
        role: ROLES[index],
        pin: chosen[index],
      });
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    const code = String(error?.code || error?.message || "enroll_failed").replace(/\d{5,}/g, "#####");
    throw new Error(code);
  } finally {
    client.release();
    await pool.end();
  }
  const lines = [
    "NAC staging staff PIN logins",
    "Branch: khobar",
    "Database project: tilzbcxvaehcgygqdzkx",
    "Device label: Staging shared iPad",
    `Device secret: ${deviceSecret}`,
    ...ROLES.map((role, index) => `${role}  employee staging-${role}  pin ${chosen[index]}`),
    "PINs are five digits. The staff record sets the role.",
  ];
  fs.writeFileSync(OUT_PATH, `${lines.join("\n")}\n`, { mode: 0o600 });
  fs.chmodSync(OUT_PATH, 0o600);
  process.stdout.write(`wrote ${OUT_PATH}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message || "seed_failed"}\n`);
  process.exit(1);
});

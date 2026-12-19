/**
 * Staging-only stock proof for Kale S. and NAC-Soaked Oats.
 * Writes tilzbcxvaehcgygqdzkx only. Never prints secrets or row dumps.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { khobarNacStockPlan, planKitchenConsumption } from "../../src/restaurant/inventory/kitchenConsumption.js";

const require = createRequire(import.meta.url);
void require;
const envPath = "/Users/raffiazarian/.nac-os-staging/restaurant.env";
const recovery = "/Users/raffiazarian/Documents/NAC-OS-SHARED/recipes/master/recipe-recovery-2026-11-29/artifacts/recipe-recovery-2026-11-29";
const mappingsPath = "/Users/raffiazarian/Documents/NAC-OS-SHARED/recipes/integration/recipe-evidence-phase2-2026-11-30/derived-line-unit-mappings.jsonl";
const STAGING = "tilzbcxvaehcgygqdzkx";
const PRODUCTION = "zeyhvjuraqnlbdycgrme";

function loadEnv(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cut = trimmed.indexOf("=");
    if (cut < 1) continue;
    out[trimmed.slice(0, cut)] = trimmed.slice(cut + 1);
  }
  return out;
}

function jsonl(path) {
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

const env = loadEnv(envPath);
const url = env.DATABASE_URL || env.RESTAURANT_DATABASE_URL || "";
if (!url.includes(STAGING) || url.includes(PRODUCTION)) {
  console.error("refused: staging database was not selected");
  process.exit(1);
}

const products = [...jsonl(`${recovery}/product-master.jsonl`), ...jsonl(`${recovery}/recipe-master.jsonl`)];
const lines = jsonl(`${recovery}/recipe-line-master.jsonl`);
const unitByChild = new Map();
for (const row of jsonl(mappingsPath)) {
  unitByChild.set(`${row.parentIdentity}|${row.childInventoryIdentity}`, row.unit);
}

function product(sku) {
  const row = products.find((item) => item.sku === sku);
  if (!row) throw new Error(`missing product ${sku}`);
  return row;
}

const kaleProduct = product("sk-0620");
const expectedKale = {
  "sk-0633": "60", "sk-0786": "20", "sk-0816": "100", "sk-0926": "5", "sk-0937": "10", "sk-0949": "1", "sk-1092": "10",
};
const kaleLines = lines.filter((row) => row.parent === kaleProduct.identity).map((row) => ({
  ingredientId: row.childInventoryIdentity,
  name: row.observedName,
  sku: row.observedSku,
  quantity: String(row.observedQuantity),
  unit: "g",
  yieldPercent: 100,
}));
if (kaleLines.length !== 7 || kaleLines.some((row) => expectedKale[row.sku] !== row.quantity)) {
  console.error("refused: Kale S. lines do not match the confirmed recipe");
  process.exit(1);
}

const oatsProduct = product("sk-2752");
const oatLines = lines.filter((row) => row.parent === oatsProduct.identity).map((row) => {
  const recorded = unitByChild.get(`${row.parent}|${row.childInventoryIdentity}`);
  if (recorded !== "Gm") throw new Error(`unexpected unit for ${row.observedSku}`);
  if (row.observedYieldPercentage == null) throw new Error(`missing yield ${row.observedSku}`);
  if (row.observedSku === "sk-1236") {
    return {
      ingredientId: row.childInventoryIdentity,
      name: row.observedName,
      sku: row.observedSku,
      quantity: "0.21352",
      unit: "L",
      yieldPercent: 100,
    };
  }
  return {
    ingredientId: row.childInventoryIdentity,
    name: row.observedName,
    sku: row.observedSku,
    quantity: String(row.observedQuantity),
    unit: "g",
    yieldPercent: Number(row.observedYieldPercentage),
  };
});

const dishes = [
  {
    label: "Kale S.",
    recipe: {
      name: "Kale S.",
      sku: "sk-0620",
      catalogueItemId: "proof-kale-s",
      versionId: "sk-0620",
      approved: true,
      consumptionSource: "nac_khobar_staging",
      lines: kaleLines,
    },
  },
  {
    label: "NAC-Soaked Oats",
    recipe: {
      name: "NAC-Soaked Oats",
      sku: "sk-2752",
      catalogueItemId: "proof-soaked-oats",
      versionId: "sk-2752",
      approved: true,
      consumptionSource: "nac_khobar_staging",
      lines: oatLines,
    },
  },
];

const pool = new pg.Pool({ connectionString: url, max: 1 });
const client = await pool.connect();

async function branch() {
  await client.query("select set_config('nac.branch','khobar', true)");
  await client.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'),''), true)");
  await client.query("select set_config('nac.consumption','staging', true)");
  const duties = await client.query(
    "select distinct email from restaurant_staff_duties where branch_id = 'khobar'",
  );
  for (const row of duties.rows) {
    await client.query("select set_config('request.jwt.claim.email', $1, true)", [row.email]);
    const allowed = await client.query("select public.restaurant_can('khobar', 'service_write') as ok");
    if (allowed.rows[0].ok) return;
  }
  throw new Error("khobar service grant missing");
}

try {
  await client.query("begin");
  await branch();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = `/Users/raffiazarian/.nac-os-staging/backups/${stamp}-khobar-stock`;
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const tables = ["restaurant_recipe_snapshots", "restaurant_staging_stock", "restaurant_consumption_movements", "restaurant_service_pins"];
  const counts = {};
  for (const table of tables) {
    const exists = await client.query("select to_regclass($1) as name", [`public.${table}`]);
    if (!exists.rows[0].name) {
      counts[table] = 0;
      continue;
    }
    const dumped = await client.query(`select * from ${table}`);
    writeFileSync(`${backupDir}/${table}.json`, JSON.stringify(dumped.rows), { mode: 0o600 });
    counts[table] = dumped.rows.length;
  }
  writeFileSync(`${backupDir}/README.txt`, "staging backup before the Khobar stock proof\n", { mode: 0o600 });
  await client.query("commit");
  console.log(`backup ${backupDir}`);
  console.log(`backup rows ${Object.entries(counts).map(([name, count]) => `${name}=${count}`).join(" ")}`);

  const before = new Map();
  for (const dish of dishes) {
    for (const line of dish.recipe.lines) {
      const current = await client.query(
        "select quantity::text as quantity, unit from restaurant_staging_stock where branch_id = 'khobar' and ingredient_id = $1 and unit = $2",
        [line.ingredientId, line.unit],
      );
      before.set(`${line.ingredientId}|${line.unit}`, current.rows[0] || null);
    }
  }

  await client.query("begin");
  await branch();
  const existing = await client.query(
    "select id from restaurant_recipe_snapshots where branch_id = 'khobar' and id = 'proof-kale-s'",
  );
  if (existing.rows[0]) {
    await client.query("rollback");
    console.log("proof already posted");
  } else {
  for (const dish of dishes) {
    await client.query(
      `insert into restaurant_recipe_snapshots (id, branch_id, catalogue_item_id, version_id, approved, document)
       values ($1, 'khobar', $2, $3, true, $4::jsonb)`,
      [dish.recipe.catalogueItemId, dish.recipe.catalogueItemId, dish.recipe.versionId, JSON.stringify(dish.recipe)],
    );
    for (const line of dish.recipe.lines) {
      const opening = line.unit === "L" ? "5" : "1000";
      await client.query(
        `insert into restaurant_staging_stock (branch_id, ingredient_id, quantity, unit)
         values ('khobar', $1, $2, $3)
         on conflict (branch_id, ingredient_id, unit) do nothing`,
        [line.ingredientId, opening, line.unit],
      );
    }
  }
  const table = (await client.query(
    `select t.id, t.label from restaurant_tables t
     where t.branch_id = 'khobar' and t.removed_at is null and t.active is not false
       and not exists (
         select 1 from restaurant_sessions s
         where s.table_id = t.id and s.branch_id = 'khobar' and s.status = 'open'
       )
     order by (t.label = '11') desc, t.label
     limit 1`,
  )).rows[0];
  if (!table) throw new Error("no free Khobar table");
  const guest = (await client.query(
    "select * from restaurant_create_guest($1, $2, $3)",
    ["khobar", "Stock proof", null],
  )).rows[0];
  const serviceDate = (await client.query("select (now() at time zone 'Asia/Riyadh')::date as service_date")).rows[0].service_date;
  const reservation = (await client.query(
    "select * from restaurant_create_reservation($1, $2, $3, $4)",
    [guest.id, 2, serviceDate, null],
  )).rows[0];
  const assigned = (await client.query(
    "select * from restaurant_assign_table($1, $2, $3)",
    [reservation.id, table.id, reservation.revision],
  )).rows[0];
  const seated = (await client.query(
    "select * from restaurant_mark_seated($1, $2)",
    [assigned.id, assigned.revision],
  )).rows[0];
  const sessionId = `session-${seated.id}`;
  await client.query("select restaurant_open_session($1, $2, $3)", [sessionId, seated.id, seated.revision]);
  const orderId = `order-${seated.id}`;
  await client.query("select restaurant_add_order($1, $2)", [orderId, sessionId]);

  const plans = [];
  for (const dish of dishes) {
    await client.query(
      `select station_code from restaurant_submit_priced_item(
        $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14
      )`,
      [orderId, dish.recipe.catalogueItemId, dish.label, 1, null, null, dish.recipe.catalogueItemId, 0, "[]", 0, 0, "SAR", 0, null],
    );
    const item = (await client.query(
      "select id from restaurant_order_items where order_id = $1 and client_key = $2",
      [orderId, dish.recipe.catalogueItemId],
    )).rows[0];
    if (!item) throw new Error(`${dish.label} was not stored`);
    const planned = khobarNacStockPlan(planKitchenConsumption({
      item: { id: item.id, catalogueItemId: dish.recipe.catalogueItemId, quantity: 1 },
      recipe: dish.recipe,
      triggerStatus: "accepted",
    }), { branchId: "khobar", recipe: dish.recipe });
    if (!planned.post) throw new Error(`${dish.label} did not post: ${planned.reason}`);
    await client.query(
      "select ingredient_id, quantity, kind from restaurant_post_consumption($1, $2, $3, $4, $5, $6::jsonb)",
      [item.id, dish.recipe.versionId, planned.kind, planned.reason, planned.idempotencyKey, JSON.stringify(planned.movements)],
    );
    plans.push({ ...dish, planned });
  }
  await client.query("commit");

  console.log(`proof committed on table ${table.label}`);
  await client.query("begin");
  await branch();
  for (const dish of plans) {
    console.log(`dish ${dish.label} sku ${dish.recipe.sku}`);
    for (const movement of dish.planned.movements) {
      const source = dish.recipe.lines.find((line) => line.ingredientId === movement.ingredientId && line.unit === movement.unit);
      const after = await client.query(
        "select quantity::text as quantity, unit from restaurant_staging_stock where branch_id = 'khobar' and ingredient_id = $1 and unit = $2",
        [movement.ingredientId, movement.unit],
      );
      const opened = before.get(`${movement.ingredientId}|${movement.unit}`);
      const opening = opened?.quantity || (movement.unit === "L" ? "5" : "1000");
      console.log([
        movement.name,
        source?.sku || "",
        `before ${opening} ${opened?.unit || movement.unit}`,
        `deducted ${movement.quantity} ${movement.unit}`,
        `after ${after.rows[0]?.quantity || "missing"} ${after.rows[0]?.unit || ""}`,
      ].join(" | "));
    }
  }
  await client.query("rollback");
  }
} catch (error) {
  await client.query("rollback").catch(() => {});
  console.error(`stopped: ${error.code || ""} ${error.message}`.trim());
  process.exit(1);
} finally {
  client.release();
  await pool.end();
}

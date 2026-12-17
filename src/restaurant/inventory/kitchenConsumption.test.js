import fs from "fs";
import path from "path";
import pg from "pg";
import { consumptionEnabled, financialRefundRestoresStock, khobarNacStockPlan, nacKhobarBrand, planKitchenConsumption } from "./kitchenConsumption";

const recipe = {
  catalogueItemId: "dish-olives",
  versionId: "olive-v1",
  approved: true,
  lines: [
    { ingredientId: "ing-olive", name: "Olives", quantity: "0.080", unit: "kg", yieldPercent: 80, unitCostMinor: 1000 },
    { ingredientId: "ing-cheese", name: "Cheese", quantity: "0.020", unit: "kg", yieldPercent: 100, modifierId: "extra-cheese", unitCostMinor: 2000 },
  ],
  preparations: [],
};

const sauce = {
  catalogueItemId: "prep-sauce",
  versionId: "sauce-v1",
  approved: true,
  outputQuantity: "1",
  outputUnit: "each",
  yieldPercent: 100,
  lines: [{ ingredientId: "ing-tomato", name: "Tomato", quantity: "0.050", unit: "kg", yieldPercent: 100 }],
};

test("Khobar stock keeps NAC- names and leaves other brands unposted", () => {
  expect(nacKhobarBrand("NAC-Orange Juice (FOH)")).toBe(true);
  expect(nacKhobarBrand("Kale Fresh")).toBe(true);
  expect(nacKhobarBrand("SPT-Breaded Chicken")).toBe(false);
  expect(nacKhobarBrand("Kale & Cabbage", "sk-2499")).toBe(false);
  const posted = {
    post: true,
    kind: "consume",
    reason: "kitchen_accepted",
    movements: [
      { name: "NAC-Orange Juice (FOH)", quantity: "1" },
      { name: "Kale Fresh", quantity: "1" },
      { name: "SPT-Breaded Chicken", quantity: "1" },
    ],
  };
  const kept = khobarNacStockPlan(posted, { branchId: "khobar", recipe: { name: "NAC-House Salad" } });
  expect(kept.post).toBe(true);
  expect(kept.activated).toBe(false);
  expect(kept.movements.map((row) => row.name)).toEqual(["NAC-Orange Juice (FOH)", "Kale Fresh"]);
  const other = khobarNacStockPlan(posted, { branchId: "khobar", recipe: { name: "MT-Alfredo Sauce" } });
  expect(other).toMatchObject({ post: false, reason: "brand_excluded", activated: false, movements: [] });
  expect(khobarNacStockPlan(posted, { branchId: "riyadh", recipe: { name: "MT-Alfredo Sauce" } })).toBe(posted);
});

test("staging consumption stays off unless staging is explicit", () => {
  expect(consumptionEnabled({ RESTAURANT_CONSUMPTION: "staging", NODE_ENV: "production" })).toBe(false);
  expect(consumptionEnabled({ RESTAURANT_CONSUMPTION: "staging", NAC_STAGING: "1" })).toBe(true);
  expect(financialRefundRestoresStock()).toBe(false);
});

test("kitchen acceptance uses the approved recipe and a retry does not deduct again", () => {
  const item = { id: "item-1", catalogueItemId: "dish-olives", quantity: 2, modifierIds: ["extra-cheese"] };
  const first = planKitchenConsumption({ item, recipe, triggerStatus: "accepted" });
  expect(first.foodCostMinor).toBe(280);
  expect(first.movements).toEqual(expect.arrayContaining([
    expect.objectContaining({ ingredientId: "ing-olive", quantity: "0.2", unit: "kg" }),
    expect.objectContaining({ ingredientId: "ing-cheese", quantity: "0.04", unit: "kg" }),
  ]));
  const retry = planKitchenConsumption({
    item, recipe, triggerStatus: "preparing", priorKeys: [first.idempotencyKey],
  });
  expect(retry.post).toBe(false);
  expect(retry.reason).toBe("already_consumed");
  const missing = planKitchenConsumption({
    item: { ...item, catalogueItemId: "unknown" }, recipe: null, triggerStatus: "accepted",
  });
  expect(missing.reason).toBe("recipe_not_approved");
  const ready = planKitchenConsumption({ item, recipe, triggerStatus: "ready" });
  expect(ready.post).toBe(true);
  expect(ready.idempotencyKey).toBe(first.idempotencyKey);
  const readyAgain = planKitchenConsumption({
    item, recipe, triggerStatus: "ready", priorKeys: [ready.idempotencyKey],
  });
  expect(readyAgain.post).toBe(false);
  expect(readyAgain.reason).toBe("already_consumed");
});

test("a nested preparation must be approved and a cancellation reverses the same quantities", () => {
  const parent = {
    ...recipe,
    preparations: [{ recipeVersionId: "sauce-v1", quantity: "1", unit: "each" }],
  };
  const blocked = planKitchenConsumption({
    item: { id: "item-2", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
    recipe: parent,
    triggerStatus: "accepted",
  });
  expect(blocked.reason).toBe("recipe_not_approved");
  const fired = planKitchenConsumption({
    item: { id: "item-2", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
    recipe: parent,
    recipeBook: { "sauce-v1": sauce },
    triggerStatus: "accepted",
  });
  expect(fired.movements.map((row) => row.ingredientId).sort()).toEqual(["ing-olive", "ing-tomato"]);
  const reversal = planKitchenConsumption({
    item: { id: "item-2", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
    recipe: parent,
    recipeBook: { "sauce-v1": sauce },
    triggerStatus: "cancelled",
    priorKeys: [fired.idempotencyKey],
  });
  expect(reversal.kind).toBe("reversal");
  expect(reversal.movements).toEqual(fired.movements);
  const missingPrepQty = planKitchenConsumption({
    item: { id: "item-3", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
    recipe: { ...recipe, preparations: [{ recipeVersionId: "sauce-v1" }] },
    recipeBook: { "sauce-v1": sauce },
    triggerStatus: "accepted",
  });
  expect(missingPrepQty).toMatchObject({ post: false, reason: "recipe_prep_quantity_missing", movements: [] });
  const missingNestedYield = planKitchenConsumption({
    item: { id: "item-4", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
    recipe: parent,
    recipeBook: {
      "sauce-v1": {
        ...sauce,
        lines: [{ ingredientId: "ing-tomato", name: "Tomato", quantity: "0.050", unit: "kg" }],
      },
    },
    triggerStatus: "accepted",
  });
  expect(missingNestedYield).toMatchObject({ post: false, reason: "recipe_yield_missing", movements: [] });
});

describe("kitchenConsumption costing and validation guards", () => {
  test("rejects missing, negative, zero, or non-finite item and recipe quantities", () => {
    const baseItem = { id: "item-x", catalogueItemId: "dish-olives", modifierIds: [] };
    expect(planKitchenConsumption({ item: { ...baseItem }, recipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "item_quantity_missing" });
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: 0 }, recipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "item_quantity_invalid" });
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: -2 }, recipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "item_quantity_invalid" });
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: Number.NaN }, recipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "item_quantity_invalid" });
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: Infinity }, recipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "item_quantity_invalid" });

    const badCostRecipe = {
      ...recipe,
      lines: [{ ingredientId: "ing-olive", name: "Olives", quantity: "0.080", unit: "kg", yieldPercent: 100, unitCostMinor: -10 }],
    };
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: 1 }, recipe: badCostRecipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "invalid_unit_cost" });

    const badYieldRecipe = {
      ...recipe,
      lines: [{ ingredientId: "ing-olive", name: "Olives", quantity: "0.080", unit: "kg", yieldPercent: 0, unitCostMinor: 100 }],
    };
    expect(planKitchenConsumption({ item: { ...baseItem, quantity: 1 }, recipe: badYieldRecipe, triggerStatus: "accepted" }))
      .toMatchObject({ post: false, reason: "recipe_yield_invalid" });
  });

  test("rejects nested preparations missing explicit quantity, yield, compatible units, or valid outputQuantity", () => {
    const baseItem = { id: "item-n", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] };
    const missingQty = { ...recipe, preparations: [{ recipeVersionId: "sauce-v1" }] };
    expect(planKitchenConsumption({
      item: baseItem,
      recipe: missingQty,
      recipeBook: { "sauce-v1": sauce },
      triggerStatus: "accepted",
    })).toMatchObject({ post: false, reason: "recipe_prep_quantity_missing" });

    const missingYieldChild = {
      ...sauce,
      yieldPercent: undefined,
      lines: [{ ingredientId: "ing-tomato", name: "Tomato", quantity: "0.050", unit: "kg" }],
    };
    expect(planKitchenConsumption({
      item: baseItem,
      recipe: { ...recipe, preparations: [{ recipeVersionId: "sauce-v1", quantity: "1", unit: "each" }] },
      recipeBook: { "sauce-v1": missingYieldChild },
      triggerStatus: "accepted",
    })).toMatchObject({ post: false, reason: "recipe_yield_missing" });

    const incompatibleUnit = {
      ...recipe,
      preparations: [{ recipeVersionId: "sauce-v1", quantity: "100", unit: "ml" }],
    };
    expect(planKitchenConsumption({
      item: baseItem,
      recipe: incompatibleUnit,
      recipeBook: { "sauce-v1": { ...sauce, outputUnit: "gram" } },
      triggerStatus: "accepted",
    })).toMatchObject({ post: false, reason: "nested_unit_incompatible" });

    const zeroOutputChild = { ...sauce, outputQuantity: "0" };
    expect(planKitchenConsumption({
      item: baseItem,
      recipe: { ...recipe, preparations: [{ recipeVersionId: "sauce-v1", quantity: "1", unit: "each" }] },
      recipeBook: { "sauce-v1": zeroOutputChild },
      triggerStatus: "accepted",
    })).toMatchObject({ post: false, reason: "nested_output_quantity_invalid" });
  });

  test("distinguishes verified zero cost from missing cost on movements", () => {
    const zeroCostRecipe = {
      ...recipe,
      lines: [{ ingredientId: "ing-olive", name: "Olives", quantity: "0.100", unit: "kg", yieldPercent: 100, unitCostMinor: 0 }],
    };
    const zeroResult = planKitchenConsumption({
      item: { id: "item-z", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
      recipe: zeroCostRecipe,
      triggerStatus: "accepted",
    });
    expect(zeroResult.post).toBe(true);
    expect(zeroResult.foodCostMinor).toBe(0);

    const missingCostRecipe = {
      ...recipe,
      lines: [{ ingredientId: "ing-olive", name: "Olives", quantity: "0.100", unit: "kg", yieldPercent: 100 }],
    };
    const missingResult = planKitchenConsumption({
      item: { id: "item-m", catalogueItemId: "dish-olives", quantity: 1, modifierIds: [] },
      recipe: missingCostRecipe,
      triggerStatus: "accepted",
    });
    expect(missingResult.post).toBe(true);
    expect(missingResult.foodCostMinor).toBeNull();
  });
});

test("the ledger refuses a refund restoration and a second post", async () => {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await expect(admin.query(
      "select * from restaurant_post_consumption('00000000-0000-4000-8000-000000000001', 'v', 'consume', 'kitchen_accepted', 'k', '[]'::jsonb)",
    )).rejects.toThrow(/consumption_disabled/);
    await admin.query("begin");
    await admin.query("select set_config('nac.consumption', 'staging', true)");
    await expect(admin.query(
      "select * from restaurant_post_consumption('00000000-0000-4000-8000-000000000001', 'v', 'reversal', 'refund', 'k', '[]'::jsonb)",
    )).rejects.toThrow(/refund_does_not_restore_stock/);
    await admin.query("rollback");
  } finally {
    await admin.end();
  }
});

test("opening stock changes once and a repeated post does not deduct again", async () => {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('fixture-consumption-table', 'khobar', 'Consumption')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('fixture-consumption-session', 'khobar', 'fixture-consumption-table', 'open')");
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('fixture-consumption-order', 'fixture-consumption-session', 'khobar', 'open')");
    const item = (await admin.query(
      `insert into restaurant_order_items (order_id, branch_id, item_name, quantity, status)
       values ('fixture-consumption-order', 'khobar', 'Olives', 1, 'queued')
       returning id, branch_id`,
    )).rows[0];
    await admin.query("select set_config('nac.consumption', 'staging', true)");
    await admin.query("select set_config('nac.branch', $1, true)", [item.branch_id]);
    await admin.query(
      "insert into restaurant_staging_stock (branch_id, ingredient_id, unit, quantity) values ($1, 'ing-proof', 'kg', 1.000)",
      [item.branch_id],
    );
    const lines = JSON.stringify([{ ingredientId: "ing-proof", quantity: "0.200", unit: "kg" }]);
    const post = "select * from restaurant_post_consumption($1, 'proof-v1', $2, $3, $4, $5::jsonb)";
    await admin.query(post, [item.id, "consume", "kitchen_accepted", "proof-key", lines]);
    await admin.query(post, [item.id, "consume", "kitchen_accepted", "proof-key", lines]);
    const held = (await admin.query(
      "select quantity::text from restaurant_staging_stock where branch_id = $1 and ingredient_id = 'ing-proof'",
      [item.branch_id],
    )).rows[0].quantity;
    expect(held).toBe("0.800");
    await admin.query(post, [item.id, "reversal", "cancelled", "proof-reverse", lines]);
    const restored = (await admin.query(
      "select quantity::text from restaurant_staging_stock where branch_id = $1 and ingredient_id = 'ing-proof'",
      [item.branch_id],
    )).rows[0].quantity;
    expect(restored).toBe("1.000");
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

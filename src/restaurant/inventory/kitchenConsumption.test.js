import fs from "fs";
import path from "path";
import pg from "pg";
import { consumptionEnabled, financialRefundRestoresStock, planKitchenConsumption } from "./kitchenConsumption";

const recipe = {
  catalogueItemId: "dish-olives",
  versionId: "olive-v1",
  approved: true,
  lines: [
    { ingredientId: "ing-olive", name: "Olives", quantity: "0.080", unit: "kg", yieldPercent: 80, unitCostMinor: 1000 },
    { ingredientId: "ing-cheese", name: "Cheese", quantity: "0.020", unit: "kg", modifierId: "extra-cheese", unitCostMinor: 2000 },
  ],
  preparations: [],
};

const sauce = {
  catalogueItemId: "prep-sauce",
  versionId: "sauce-v1",
  approved: true,
  lines: [{ ingredientId: "ing-tomato", name: "Tomato", quantity: "0.050", unit: "kg", yieldPercent: 100 }],
};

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
});

test("a nested preparation must be approved and a cancellation reverses the same quantities", () => {
  const parent = {
    ...recipe,
    preparations: [{ recipeVersionId: "sauce-v1", quantity: "1" }],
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
  expect(missingPrepQty).toEqual({ post: false, reason: "recipe_quantity_missing", movements: [] });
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
  expect(missingNestedYield).toEqual({ post: false, reason: "nested_yield_missing", movements: [] });
});

test("the ledger refuses a refund restoration and a second post", async () => {
  const env = {};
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
    const item = (await admin.query("select id, branch_id from restaurant_order_items limit 1")).rows[0];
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

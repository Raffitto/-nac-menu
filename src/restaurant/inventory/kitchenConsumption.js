import { addDecimal, divideDecimal, multiplyDecimal } from "../../inventory/inventoryIntelligence.js";

/** Staging posts stock only after an explicit flag. Production stays off. */
export function consumptionEnabled(env = process.env) {
  if (env.RESTAURANT_CONSUMPTION !== "staging") return false;
  if (env.NAC_STAGING === "1" || env.REACT_APP_NAC_STAGING === "1") return true;
  return false;
}

export const CONSUMPTION_TRIGGER = "kitchen_accepted";

function validPositiveNumber(value) {
  if (value == null || value === "") return false;
  const num = Number(value);
  return Number.isFinite(num) && num > 0;
}

function gross(quantity, yieldPercent) {
  const yieldValue = String(yieldPercent ?? "100");
  const num = Number(yieldValue);
  if (!Number.isFinite(num) || num <= 0 || num > 100) return null;
  return divideDecimal(quantity, divideDecimal(yieldValue, "100"));
}

function lineQuantity(line, portions, isNested = false) {
  if (!validPositiveNumber(line.quantity)) return { ok: false, reason: "recipe_quantity_missing" };
  if (isNested) {
    if (line.yieldPercent == null || line.yieldPercent === "") {
      return { ok: false, reason: "nested_yield_missing" };
    }
  }
  const net = multiplyDecimal(String(line.quantity), String(portions));
  const value = gross(net, line.yieldPercent ?? 100);
  if (value == null) return { ok: false, reason: "yield_invalid" };
  return { ok: true, quantity: value };
}

function walk(recipe, portions, book, seen, movements, isNested = false) {
  if (!recipe || recipe.approved !== true) return { ok: false, reason: "recipe_not_approved" };
  if (!validPositiveNumber(portions)) return { ok: false, reason: "recipe_quantity_missing" };
  if (seen.has(recipe.versionId)) return { ok: false, reason: "recipe_cycle" };
  const lines = recipe.lines || [];
  const preparations = recipe.preparations || [];
  if (!lines.length && !preparations.length) return { ok: false, reason: "recipe_lines_missing" };
  seen.add(recipe.versionId);
  for (const line of lines) {
    if (!line.ingredientId || line.quantity == null || !line.unit) {
      return { ok: false, reason: "recipe_quantity_missing" };
    }
    const calc = lineQuantity(line, portions, isNested);
    if (!calc.ok) return { ok: false, reason: calc.reason };
    const quantity = calc.quantity;
    const existing = movements.find((row) => row.ingredientId === line.ingredientId && row.unit === line.unit);
    if (existing) {
      existing.quantity = addDecimal(existing.quantity, quantity);
      if (existing.unitCostMinor == null || line.unitCostMinor == null || existing.unitCostMinor !== line.unitCostMinor) {
        existing.unitCostMinor = null;
      }
    } else movements.push({
      ingredientId: line.ingredientId,
      name: line.name || line.ingredientId,
      quantity,
      unit: line.unit,
      unitCostMinor: line.unitCostMinor ?? null,
    });
  }
  for (const prep of preparations) {
    if (!validPositiveNumber(prep.quantity)) return { ok: false, reason: "recipe_quantity_missing" };
    const child = book[prep.recipeVersionId];
    if (!child || child.approved !== true) return { ok: false, reason: "recipe_not_approved" };
    if (prep.yieldPercent != null) {
      const y = Number(prep.yieldPercent);
      if (!Number.isFinite(y) || y <= 0 || y > 100) return { ok: false, reason: "yield_invalid" };
    }
    const scaled = prep.yieldPercent != null
      ? gross(multiplyDecimal(String(portions), String(prep.quantity)), prep.yieldPercent)
      : multiplyDecimal(String(portions), String(prep.quantity));
    if (scaled == null) return { ok: false, reason: "yield_invalid" };
    const nested = walk(child, scaled, book, seen, movements, true);
    if (!nested.ok) return nested;
  }
  seen.delete(recipe.versionId);
  return { ok: true };
}

export function planKitchenConsumption({
  item,
  recipe,
  recipeBook = {},
  priorKeys = [],
  triggerStatus,
} = {}) {
  const fire = triggerStatus === "accepted" || triggerStatus === "preparing";
  const cancel = triggerStatus === "cancelled";
  if (!fire && !cancel) return { post: false, reason: "trigger_not_reached", movements: [] };
  if (!recipe || recipe.approved !== true || recipe.catalogueItemId !== item?.catalogueItemId) {
    return { post: false, reason: "recipe_not_approved", movements: [] };
  }
  if (!validPositiveNumber(item?.quantity)) {
    return { post: false, reason: "recipe_quantity_missing", movements: [] };
  }
  const selected = {
    ...recipe,
    lines: (recipe.lines || []).filter((line) => !line.modifierId || (item.modifierIds || []).includes(line.modifierId)),
  };
  const consumeKey = `consume:${item.id}:${recipe.versionId}`;
  const reverseKey = `reverse:${item.id}:${recipe.versionId}`;
  const movements = [];
  const planned = walk(selected, item.quantity, recipeBook, new Set(), movements, false);
  if (!planned.ok) return { post: false, reason: planned.reason, movements: [] };
  if (cancel) {
    if (!priorKeys.includes(consumeKey)) return { post: false, reason: "nothing_consumed", movements: [] };
    if (priorKeys.includes(reverseKey)) return { post: false, reason: "already_reversed", movements: [], idempotencyKey: reverseKey };
    return { post: true, kind: "reversal", reason: "cancelled", idempotencyKey: reverseKey, movements, foodCostMinor: foodCost(movements) };
  }
  if (priorKeys.includes(consumeKey)) {
    return { post: false, reason: "already_consumed", movements: [], idempotencyKey: consumeKey };
  }
  return { post: true, kind: "consume", reason: CONSUMPTION_TRIGGER, idempotencyKey: consumeKey, movements, foodCostMinor: foodCost(movements) };
}

function foodCost(movements) {
  if (movements.some((row) => row.unitCostMinor == null)) return null;
  return movements.reduce((total, row) => total + Math.round(Number(row.quantity) * Number(row.unitCostMinor)), 0);
}

export function financialRefundRestoresStock() {
  return false;
}

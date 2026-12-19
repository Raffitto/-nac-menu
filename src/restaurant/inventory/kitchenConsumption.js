import {
  addDecimal,
  convertToCanonicalQuantity,
  divideDecimal,
  multiplyDecimal,
  normalizeMeasurementUnit,
} from "../../inventory/inventoryIntelligence.js";

/** Staging posts stock only after an explicit flag. Production stays off. */
export function consumptionEnabled(env = process.env) {
  if (env.RESTAURANT_CONSUMPTION !== "staging") return false;
  if (env.NAC_STAGING === "1" || env.REACT_APP_NAC_STAGING === "1") return true;
  return false;
}

export const CONSUMPTION_TRIGGER = "kitchen_accepted";

const EXCLUDED_BRAND_SKUS = new Set(["sk-2499", "sk-2274", "sk-2275", "sk-2226", "sk-1297", "sk-1917"]);
const OTHER_BRAND_NAME = /^(SPT|MT|LCN|AG|LV|SN|CART|Cart)-/;

/** Other-brand products stay out of Khobar stock. Confirmed NAC dish lines stay in. */
export function nacKhobarBrand(name, sku = "") {
  if (EXCLUDED_BRAND_SKUS.has(String(sku || ""))) return false;
  return !OTHER_BRAND_NAME.test(String(name || ""));
}

export function khobarNacStockPlan(plan, { branchId, recipe } = {}) {
  if (branchId !== "khobar" || !plan) return plan;
  if (!plan.post) return plan;
  if (!nacKhobarBrand(recipe?.name, recipe?.sku)) {
    return { ...plan, post: false, reason: "brand_excluded", movements: [], activated: false };
  }
  const movements = (plan.movements || []).filter((row) => nacKhobarBrand(row.name, row.sku));
  if (!movements.length) {
    return { ...plan, post: false, reason: "brand_excluded", movements: [], activated: false };
  }
  return { ...plan, movements, activated: false };
}

const DECIMAL_PATTERN = /^\d+(\.\d+)?$/;

/** null = absent, false = present but not a positive decimal, string = valid. */
function positiveDecimal(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean" || typeof value === "object") return false;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 && !/e/i.test(String(value)) ? String(value) : false;
  }
  if (typeof value === "string" && DECIMAL_PATTERN.test(value.trim()) && Number(value) > 0) return value.trim();
  return false;
}

function fail(reason, detail) {
  return { ok: false, reason, errors: [{ code: reason, severity: "blocker", ...detail }] };
}

function gross(quantity, yieldPercent) {
  return divideDecimal(quantity, divideDecimal(yieldPercent, "100"));
}

function validYield(value) {
  const parsed = positiveDecimal(value);
  if (parsed === null || parsed === false) return parsed;
  return Number(parsed) <= 100 ? parsed : false;
}

function walk(recipe, portions, book, seen, movements, { isNested = false } = {}) {
  if (!recipe || recipe.approved !== true) {
    return fail("recipe_not_approved", { message: "Recipe or nested preparation is not approved." });
  }
  if (!recipe.versionId) {
    return fail("recipe_version_missing", { message: "Recipe has no version identifier." });
  }
  if (seen.has(recipe.versionId)) {
    return fail("recipe_cycle", { versionId: recipe.versionId, message: "Recipe preparations form a cycle." });
  }
  const lines = recipe.lines || [];
  const preparations = recipe.preparations || [];
  if (!lines.length && !preparations.length) {
    return fail("recipe_lines_missing", { versionId: recipe.versionId, message: "Recipe has no ingredient lines or preparations." });
  }
  seen.add(recipe.versionId);

  let effectivePortions = String(portions);
  if (isNested && recipe.yieldPercent !== undefined) {
    const prepYield = validYield(recipe.yieldPercent);
    if (prepYield === null || prepYield === false) {
      return fail("nested_yield_invalid", { versionId: recipe.versionId, field: "yieldPercent", message: "Nested preparation yield is invalid." });
    }
    effectivePortions = divideDecimal(effectivePortions, divideDecimal(prepYield, "100"));
  }

  for (const line of lines) {
    const where = { versionId: recipe.versionId, ingredientId: line.ingredientId || null };
    if (!line.ingredientId || !line.unit) {
      return fail("recipe_quantity_missing", {
        ...where,
        field: !line.ingredientId ? "ingredientId" : "unit",
        message: "Line has no ingredient or unit.",
      });
    }
    if (line.unitCostMinor != null) {
      const costNum = Number(line.unitCostMinor);
      if (typeof line.unitCostMinor === "boolean" || !Number.isFinite(costNum) || costNum < 0) {
        return fail("invalid_unit_cost", { ...where, field: "unitCostMinor", message: "Line unit cost is invalid." });
      }
    }
    const quantity = positiveDecimal(line.quantity);
    if (quantity === null) {
      return fail("recipe_quantity_missing", { ...where, field: "quantity", message: "Line quantity is missing; it is not defaulted." });
    }
    if (quantity === false) {
      return fail("recipe_quantity_invalid", { ...where, field: "quantity", message: "Line quantity is not a positive number." });
    }
    const yieldValue = validYield(line.yieldPercent);
    if (yieldValue === null) {
      return fail("recipe_yield_missing", { ...where, field: "yieldPercent", message: "Line yield is missing; it is not defaulted to 100." });
    }
    if (yieldValue === false) {
      return fail("recipe_yield_invalid", { ...where, field: "yieldPercent", message: "Line yield must be a positive number <= 100." });
    }
    const net = multiplyDecimal(quantity, effectivePortions);
    const grossQuantity = gross(net, yieldValue);
    const existing = movements.find((row) => row.ingredientId === line.ingredientId && row.unit === line.unit);
    if (existing) {
      existing.quantity = addDecimal(existing.quantity, grossQuantity);
      if (existing.unitCostMinor == null || line.unitCostMinor == null || existing.unitCostMinor !== line.unitCostMinor) {
        existing.unitCostMinor = null;
      }
    } else {
      movements.push({
        ingredientId: line.ingredientId,
        name: line.name || line.ingredientId,
        quantity: grossQuantity,
        unit: line.unit,
        unitCostMinor: line.unitCostMinor ?? null,
      });
    }
  }

  for (const prep of preparations) {
    const where = { versionId: recipe.versionId, preparationVersionId: prep.recipeVersionId || null };
    if (!prep.recipeVersionId) {
      return fail("recipe_dependency_unresolved", { ...where, message: "Preparation reference has no version identifier." });
    }
    const child = book[prep.recipeVersionId];
    if (!child || child.approved !== true) {
      return fail("recipe_not_approved", { ...where, message: "Nested preparation is missing or not approved." });
    }
    const prepQuantity = positiveDecimal(prep.quantity);
    if (prepQuantity === null) {
      return fail("recipe_prep_quantity_missing", { ...where, field: "quantity", message: "Preparation quantity is missing; it is not defaulted to 1." });
    }
    if (prepQuantity === false) {
      return fail("recipe_quantity_invalid", { ...where, field: "quantity", message: "Preparation quantity is not a positive number." });
    }
    let prepQty = prepQuantity;
    if (prep.yieldPercent !== undefined) {
      const prepYield = validYield(prep.yieldPercent);
      if (prepYield === null || prepYield === false) {
        return fail("nested_yield_invalid", { ...where, field: "yieldPercent", message: "Preparation yield is invalid." });
      }
      prepQty = divideDecimal(prepQty, divideDecimal(prepYield, "100"));
    }
    if (prep.unit != null || child.outputUnit != null) {
      const prepUnit = normalizeMeasurementUnit(prep.unit);
      const outUnit = normalizeMeasurementUnit(child.outputUnit);
      if (!prepUnit || !outUnit) {
        return fail("nested_unit_missing", { ...where, field: "unit", message: "Nested preparation unit or output unit is missing." });
      }
      try {
        prepQty = convertToCanonicalQuantity({
          quantity: prepQty,
          originalUnit: prepUnit,
          canonicalUnit: outUnit,
          verifiedConversionFactor: prep.verifiedConversionFactor ?? null,
        }).canonicalQuantity;
      } catch {
        return fail("nested_unit_incompatible", { ...where, field: "unit", message: "Nested preparation unit is incompatible with output unit." });
      }
    }
    let outputQty = "1";
    if (child.outputQuantity !== undefined) {
      const parsedOut = positiveDecimal(child.outputQuantity);
      if (!parsedOut) {
        return fail("nested_output_quantity_invalid", { ...where, field: "outputQuantity", message: "Preparation outputQuantity is invalid." });
      }
      outputQty = parsedOut;
    }
    const childPortions = divideDecimal(multiplyDecimal(effectivePortions, prepQty), outputQty);
    const nested = walk(child, childPortions, book, seen, movements, { isNested: true });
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
  const fire = triggerStatus === "accepted" || triggerStatus === "preparing" || triggerStatus === "ready";
  const cancel = triggerStatus === "cancelled";
  if (!fire && !cancel) return { post: false, reason: "trigger_not_reached", movements: [] };
  if (!recipe || recipe.approved !== true || recipe.catalogueItemId !== item?.catalogueItemId) {
    return { post: false, reason: "recipe_not_approved", movements: [] };
  }
  const itemQty = positiveDecimal(item?.quantity);
  if (itemQty === null) {
    return {
      post: false,
      reason: "item_quantity_missing",
      errors: [{ code: "item_quantity_missing", severity: "blocker", field: "quantity", message: "Order item quantity is missing." }],
      movements: [],
    };
  }
  if (itemQty === false) {
    return {
      post: false,
      reason: "item_quantity_invalid",
      errors: [{ code: "item_quantity_invalid", severity: "blocker", field: "quantity", message: "Order item quantity is invalid." }],
      movements: [],
    };
  }
  const selected = {
    ...recipe,
    lines: (recipe.lines || []).filter((line) => !line.modifierId || (item.modifierIds || []).includes(line.modifierId)),
  };
  const consumeKey = `consume:${item.id}:${recipe.versionId}`;
  const reverseKey = `reverse:${item.id}:${recipe.versionId}`;
  const movements = [];
  const planned = walk(selected, itemQty, recipeBook, new Set(), movements, { isNested: false });
  if (!planned.ok) return { post: false, reason: planned.reason, errors: planned.errors || [], movements: [] };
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
  if (movements.some((row) => (
    row.unitCostMinor == null
    || typeof row.unitCostMinor === "boolean"
    || !Number.isFinite(Number(row.unitCostMinor))
    || Number(row.unitCostMinor) < 0
    || !Number.isFinite(Number(row.quantity))
    || Number(row.quantity) <= 0
  ))) return null;
  return movements.reduce((total, row) => total + Math.round(Number(row.quantity) * Number(row.unitCostMinor)), 0);
}

export function financialRefundRestoresStock() {
  return false;
}

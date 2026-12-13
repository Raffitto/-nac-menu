import {
  addDecimal,
  compareDecimal,
  convertToCanonicalQuantity,
  multiplyDecimal,
  normalizeMeasurementUnit,
} from "../inventoryIntelligence";
import { explodeRecipe } from "./recipeExplosion";

function nonNegativeDecimal(value) {
  if (value == null || typeof value === "boolean" || typeof value === "object") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  try {
    return compareDecimal(raw, "0") >= 0 ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Shadow theoretical consumption.
 * Sales times a verified recipe. This never creates a stock movement.
 */
export function theoreticalConsumption({
  branchId,
  businessDate,
  sales = [],
  inventory = [],
  components = [],
  costs = [],
} = {}) {
  const explosion = explodeRecipe({
    lines: sales.map((line) => ({
      sku: line.sku,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      inventoryId: line.inventoryId || null,
    })),
    inventory,
    components,
    rootKey: `sale:${branchId || "unknown"}:${businessDate || "unknown"}`,
  });
  const usage = explosion.totals.map((row) => {
    const cost = costs.find((item) => item.sku === row.sku);
    const validUnitCost = cost ? nonNegativeDecimal(cost.unitCost) : null;
    let computedCost = null;
    if (validUnitCost != null) {
      let effectiveQty = row.quantity;
      if (cost.unit) {
        const costUnit = normalizeMeasurementUnit(cost.unit);
        const rowUnit = normalizeMeasurementUnit(row.unit);
        if (!costUnit || !rowUnit) {
          effectiveQty = null;
        } else if (costUnit !== rowUnit) {
          try {
            effectiveQty = convertToCanonicalQuantity({
              quantity: row.quantity,
              originalUnit: rowUnit,
              canonicalUnit: costUnit,
            }).canonicalQuantity;
          } catch {
            effectiveQty = null;
          }
        }
      }
      if (effectiveQty != null) {
        computedCost = multiplyDecimal(effectiveQty, validUnitCost);
      }
    }
    return {
      sku: row.sku,
      name: row.name,
      quantity: row.quantity,
      unit: row.unit,
      cost: computedCost,
      costBasis: computedCost != null ? "verified_purchase_cost" : "unavailable",
    };
  });
  const requested = sales.length;
  const unresolved = explosion.issues.length;
  return {
    shadow: true,
    postsStock: false,
    branchId: branchId || null,
    businessDate: businessDate || null,
    usage,
    issues: explosion.issues,
    coverage: requested === 0 ? null : {
      requested,
      unresolved,
      complete: explosion.complete,
    },
    limitations: explosion.complete ? [] : ["Recipe coverage is incomplete. This is not a complete consumption figure."],
    totalKnownCost: usage.reduce((sum, row) => (row.cost == null ? sum : (sum == null ? row.cost : addDecimal(sum, row.cost))), null),
  };
}

export function explainTheoreticalConsumption(result) {
  if (!result) return "No calculation was run.";
  const lines = result.usage.map((row) => `${row.name}: ${row.quantity} ${row.unit}`);
  const gap = result.limitations[0] || "Coverage is complete for the supplied sales lines.";
  return [
    `Branch ${result.branchId || "unspecified"}, ${result.businessDate || "unspecified date"}.`,
    "Theoretical consumption only. No stock was posted.",
    lines.join("; ") || "No resolved usage.",
    gap,
  ].join(" ");
}

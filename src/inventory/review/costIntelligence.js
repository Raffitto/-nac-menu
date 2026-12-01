/**
 * Cost intelligence over recovered evidence.
 * Historical observations stay historical. They are never approved current costs.
 */

export function classifyEvidenceCost({
  sourceLineCost = null,
  historicalPrice = null,
  approvedCurrentCost = null,
} = {}) {
  if (approvedCurrentCost != null && approvedCurrentCost !== "") {
    return {
      class: "approved_current",
      value: String(approvedCurrentCost),
      confidence: "approved",
      usableForOperationalFoodCost: true,
    };
  }
  if (historicalPrice?.status === "VERIFIED_HISTORICAL_PRICE_OBSERVATION" && historicalPrice.price != null) {
    return {
      class: "historical_purchase",
      value: String(historicalPrice.price),
      confidence: "historical",
      usableForOperationalFoodCost: false,
      currency: historicalPrice.currency || "SAR",
      purchaseDate: historicalPrice.purchaseDate || null,
    };
  }
  if (sourceLineCost?.status === "SOURCE_OBSERVED_NOT_APPROVED_COST" && sourceLineCost.observedIngredientCost != null) {
    return {
      class: "historical_source_observed",
      value: String(sourceLineCost.observedIngredientCost),
      confidence: "estimated",
      usableForOperationalFoodCost: false,
      currency: sourceLineCost.currency,
      costEffectiveDate: null,
    };
  }
  return {
    class: "missing",
    value: null,
    confidence: "none",
    usableForOperationalFoodCost: false,
  };
}

export function calculateRecipeEvidenceCost({ lines = [], costByIngredient = {} } = {}) {
  let foodCost = 0;
  let missing = 0;
  let historical = 0;
  let approved = 0;
  const detail = [];
  for (const line of lines) {
    const cost = classifyEvidenceCost(costByIngredient[line.ingredientIdentity] || {});
    if (cost.class === "missing" || cost.value == null || line.quantity == null) {
      missing += 1;
      detail.push({ observationKey: line.observationKey, class: cost.class, lineCost: null });
      continue;
    }
    const lineCost = Number(line.quantity) * Number(cost.value);
    if (!Number.isFinite(lineCost)) {
      missing += 1;
      detail.push({ observationKey: line.observationKey, class: "invalid", lineCost: null });
      continue;
    }
    if (cost.usableForOperationalFoodCost) {
      approved += 1;
      foodCost += lineCost;
    } else {
      historical += 1;
    }
    detail.push({
      observationKey: line.observationKey,
      class: cost.class,
      confidence: cost.confidence,
      lineCost: cost.usableForOperationalFoodCost ? lineCost : null,
      historicalLineCost: cost.usableForOperationalFoodCost ? null : lineCost,
    });
  }
  return {
    operationalFoodCost: missing === 0 && approved === lines.length ? foodCost : null,
    historicalEstimateOnly: historical > 0,
    missingCosts: missing,
    approvedLineCosts: approved,
    foodCostPercentage: null,
    detail,
  };
}

export function foodCostPercentage({ foodCost, sellPrice } = {}) {
  if (foodCost == null || sellPrice == null || Number(sellPrice) <= 0) return null;
  return (Number(foodCost) / Number(sellPrice)) * 100;
}

/**
 * Nested preparation costs stay historical unless every child carries an approved current cost.
 */
export function nestedPreparationCost({ childCosts = [], branchId = "khobar" } = {}) {
  if (branchId !== "khobar") {
    return {
      branchId,
      operationalFoodCost: null,
      historicalEstimateOnly: false,
      missingCosts: childCosts.length,
      reason: "branch_isolated",
      provenance: "none",
    };
  }
  let missing = 0;
  let historical = 0;
  let approved = 0;
  let approvedTotal = 0;
  let historicalTotal = 0;
  for (const child of childCosts) {
    const classified = classifyEvidenceCost(child);
    if (classified.class === "missing" || classified.value == null) {
      missing += 1;
      continue;
    }
    const amount = Number(classified.value);
    if (!Number.isFinite(amount)) {
      missing += 1;
      continue;
    }
    if (classified.usableForOperationalFoodCost) {
      approved += 1;
      approvedTotal += amount;
    } else {
      historical += 1;
      historicalTotal += amount;
    }
  }
  return {
    branchId,
    operationalFoodCost: missing === 0 && historical === 0 && approved === childCosts.length ? approvedTotal : null,
    historicalEstimate: historical > 0 ? historicalTotal : null,
    historicalEstimateOnly: historical > 0,
    missingCosts: missing,
    approvedLineCosts: approved,
    foodCostPercentage: null,
    provenance: approved > 0 && historical === 0 && missing === 0 ? "approved_current" : historical > 0 ? "historical_evidence" : "missing",
    confidence: approved > 0 && historical === 0 && missing === 0 ? "approved" : historical > 0 ? "historical" : "none",
  };
}

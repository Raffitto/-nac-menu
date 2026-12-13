/**
 * Cost intelligence over recovered evidence.
 * Historical observations stay historical. They are never approved current costs.
 */
import {
  areUnitsCompatible,
  convertToCanonicalQuantity,
  normalizeMeasurementUnit,
} from "../inventoryIntelligence";

function parseNonNegativeNumber(value, { allowZero = true } = {}) {
  if (value == null || typeof value === "boolean" || typeof value === "object") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  if (allowZero ? num < 0 : num <= 0) return null;
  return num;
}

function isValidIsoDate(value) {
  if (value == null || typeof value !== "string" || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

/**
 * Explicit adapter for Phase 2 historical-price-observations.jsonl rows
 * (`preVatUnitPrice`, `priceUnit`, `currency`, `purchaseDate`).
 * Always stays historical (`usableForOperationalFoodCost: false`).
 */
export function adaptHistoricalPriceObservation(observation) {
  if (!observation || typeof observation !== "object" || Array.isArray(observation)) return null;
  if (observation.status !== "VERIFIED_HISTORICAL_PRICE_OBSERVATION") return null;
  const rawPrice = observation.preVatUnitPrice ?? observation.price;
  const parsed = parseNonNegativeNumber(rawPrice);
  if (parsed == null) return null;
  const rawUnit = observation.priceUnit || observation.unit || null;
  const normalizedUnit = rawUnit ? normalizeMeasurementUnit(rawUnit) : null;
  return {
    status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION",
    price: String(parsed),
    priceUnit: rawUnit,
    normalizedPriceUnit: normalizedUnit,
    purchaseUnit: observation.purchaseUnit || null,
    currency: observation.currency || "SAR",
    purchaseDate: observation.purchaseDate || null,
    priceEvidenceId: observation.priceEvidenceId || null,
    inventoryIdentity: observation.inventoryIdentity || null,
  };
}

export function validateApprovedCurrentCost(
  approvedCurrentCost,
  { branchId = "khobar", lineUnit = null, asOfDate = null, expectedCurrency = "SAR" } = {},
) {
  if (!approvedCurrentCost || typeof approvedCurrentCost !== "object" || Array.isArray(approvedCurrentCost)) {
    return { ok: false, reason: "approved_cost_object_required" };
  }
  if (
    approvedCurrentCost.historical === true
    || approvedCurrentCost.approved === false
    || approvedCurrentCost.status === "VERIFIED_HISTORICAL_PRICE_OBSERVATION"
    || approvedCurrentCost.status === "SOURCE_OBSERVED_NOT_APPROVED_COST"
  ) {
    return { ok: false, reason: "historical_cost_cannot_be_approved" };
  }
  if (approvedCurrentCost.approved !== true && approvedCurrentCost.status !== "APPROVED_CURRENT_COST") {
    return { ok: false, reason: "explicit_approval_required" };
  }
  const provenance = approvedCurrentCost.approvedBy || approvedCurrentCost.approvalId || approvedCurrentCost.provenance || null;
  if (!provenance) {
    return { ok: false, reason: "missing_approval_provenance" };
  }
  const unitCost = parseNonNegativeNumber(
    approvedCurrentCost.unitCost ?? approvedCurrentCost.value ?? approvedCurrentCost.price,
  );
  if (unitCost == null) {
    return { ok: false, reason: "invalid_approved_unit_cost" };
  }
  const currency = typeof approvedCurrentCost.currency === "string"
    ? approvedCurrentCost.currency.trim().toUpperCase()
    : "";
  if (!currency || (expectedCurrency && currency !== expectedCurrency)) {
    return { ok: false, reason: "invalid_or_mismatched_currency" };
  }
  const rawUnit = approvedCurrentCost.unit || approvedCurrentCost.costUnit || approvedCurrentCost.unitBasis || null;
  const normalizedCostUnit = normalizeMeasurementUnit(rawUnit);
  if (!normalizedCostUnit) {
    return { ok: false, reason: "invalid_cost_unit" };
  }
  if (lineUnit != null) {
    const normalizedLineUnit = normalizeMeasurementUnit(lineUnit);
    if (!normalizedLineUnit || !areUnitsCompatible(normalizedLineUnit, normalizedCostUnit)) {
      return { ok: false, reason: "incompatible_cost_unit" };
    }
  }
  const costBranch = typeof approvedCurrentCost.branchId === "string" ? approvedCurrentCost.branchId.trim() : "";
  if (!costBranch || costBranch !== branchId) {
    return { ok: false, reason: "branch_mismatch" };
  }
  const effectiveFrom = approvedCurrentCost.effectiveFrom || approvedCurrentCost.effectiveDate || null;
  if (!isValidIsoDate(effectiveFrom)) {
    return { ok: false, reason: "missing_effective_date" };
  }
  if (asOfDate != null) {
    if (!isValidIsoDate(asOfDate)) return { ok: false, reason: "invalid_as_of_date" };
    const asOfMs = Date.parse(asOfDate);
    if (Date.parse(effectiveFrom) > asOfMs) {
      return { ok: false, reason: "cost_not_yet_effective" };
    }
    const effectiveTo = approvedCurrentCost.effectiveTo || null;
    if (effectiveTo != null) {
      if (!isValidIsoDate(effectiveTo) || asOfMs >= Date.parse(effectiveTo)) {
        return { ok: false, reason: "cost_expired" };
      }
    }
  }
  return {
    ok: true,
    unitCost,
    currency,
    unit: normalizedCostUnit,
    rawUnit,
    branchId: costBranch,
    effectiveFrom,
    provenance,
  };
}

export function classifyEvidenceCost({
  sourceLineCost = null,
  historicalPrice = null,
  approvedCurrentCost = null,
  branchId = "khobar",
  lineUnit = null,
  asOfDate = null,
} = {}) {
  if (approvedCurrentCost != null && approvedCurrentCost !== "") {
    const validated = validateApprovedCurrentCost(approvedCurrentCost, { branchId, lineUnit, asOfDate });
    if (!validated.ok) {
      return {
        class: "invalid_approved_cost",
        value: null,
        confidence: "none",
        usableForOperationalFoodCost: false,
        reason: validated.reason,
      };
    }
    return {
      class: "approved_current",
      value: String(validated.unitCost),
      confidence: "approved",
      usableForOperationalFoodCost: true,
      currency: validated.currency,
      unit: validated.unit,
      branchId: validated.branchId,
      effectiveDate: validated.effectiveFrom,
      approvalProvenance: validated.provenance,
    };
  }
  if (historicalPrice != null) {
    if (historicalPrice.status === "VERIFIED_HISTORICAL_PRICE_OBSERVATION") {
      const adapted = adaptHistoricalPriceObservation(historicalPrice);
      if (!adapted) {
        return {
          class: "invalid_historical_cost",
          value: null,
          confidence: "none",
          usableForOperationalFoodCost: false,
          reason: "invalid_historical_price",
        };
      }
      return {
        class: "historical_purchase",
        value: adapted.price,
        priceUnit: adapted.priceUnit,
        normalizedPriceUnit: adapted.normalizedPriceUnit,
        purchaseUnit: adapted.purchaseUnit,
        confidence: "historical",
        usableForOperationalFoodCost: false,
        currency: adapted.currency,
        purchaseDate: adapted.purchaseDate,
        priceEvidenceId: adapted.priceEvidenceId,
      };
    }
  }
  if (sourceLineCost?.status === "SOURCE_OBSERVED_NOT_APPROVED_COST") {
    const observed = parseNonNegativeNumber(sourceLineCost.observedIngredientCost);
    if (observed == null) {
      return {
        class: "historical_source_observed_unpriced",
        value: null,
        confidence: "none",
        usableForOperationalFoodCost: false,
        currency: sourceLineCost.currency || null,
        costEffectiveDate: null,
      };
    }
    return {
      class: "historical_source_observed",
      value: String(observed),
      isLineTotalObservation: true,
      sourceQuantity: sourceLineCost.sourceQuantity ?? null,
      sourceUnit: sourceLineCost.sourceUnit ?? null,
      confidence: "estimated",
      usableForOperationalFoodCost: false,
      currency: sourceLineCost.currency || null,
      costEffectiveDate: sourceLineCost.costEffectiveDate || null,
    };
  }
  return {
    class: "missing",
    value: null,
    confidence: "none",
    usableForOperationalFoodCost: false,
  };
}

export function calculateRecipeEvidenceCost({
  lines = [],
  costByIngredient = {},
  branchId = "khobar",
  asOfDate = null,
  nestedBlockers = [],
  finishedYield = null,
} = {}) {
  if (branchId !== "khobar") {
    return {
      operationalFoodCost: null,
      historicalEstimateOnly: false,
      missingCosts: Array.isArray(lines) ? lines.length : 0,
      invalidLines: 0,
      approvedLineCosts: 0,
      foodCostPercentage: null,
      reason: "branch_isolated",
      detail: [],
    };
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    return {
      operationalFoodCost: null,
      historicalEstimateOnly: false,
      missingCosts: 0,
      invalidLines: 0,
      approvedLineCosts: 0,
      foodCostPercentage: null,
      reason: "empty_recipe_lines",
      detail: [],
    };
  }
  if (finishedYield != null) {
    const yieldPct = finishedYield.yieldPercent != null
      ? parseNonNegativeNumber(finishedYield.yieldPercent, { allowZero: false })
      : null;
    const outQty = finishedYield.outputQuantity != null
      ? parseNonNegativeNumber(finishedYield.outputQuantity, { allowZero: false })
      : null;
    if ((finishedYield.yieldPercent != null && (yieldPct == null || yieldPct > 100))
      || (finishedYield.outputQuantity != null && outQty == null)) {
      return {
        operationalFoodCost: null,
        historicalEstimateOnly: false,
        missingCosts: lines.length,
        invalidLines: lines.length,
        approvedLineCosts: 0,
        foodCostPercentage: null,
        reason: "invalid_finished_yield",
        detail: [],
      };
    }
  }

  let foodCost = 0;
  let missing = 0;
  let invalid = 0;
  let historical = 0;
  let approved = 0;
  let approvedCurrency = null;
  const detail = [];

  for (const line of lines) {
    const quantity = parseNonNegativeNumber(line?.quantity, { allowZero: false });
    const normalizedLineUnit = normalizeMeasurementUnit(line?.unit);
    const hasBlockedUnitOrConversion = !normalizedLineUnit
      || line?.unitStatus === "MISSING"
      || line?.conversionStatus === "CONFLICTING"
      || line?.conversionStatus === "MISSING_CONVERSION"
      || line?.conversionStatus === "INCOMPATIBLE";
    const costInput = costByIngredient[line?.ingredientIdentity] || {};
    const cost = classifyEvidenceCost({
      ...costInput,
      branchId,
      lineUnit: line?.unit ?? null,
      asOfDate,
    });

    if (quantity == null || hasBlockedUnitOrConversion) {
      invalid += 1;
      missing += 1;
      if (!cost.usableForOperationalFoodCost && (cost.class === "historical_purchase" || cost.class === "historical_source_observed" || cost.class === "historical_source_observed_unpriced")) {
        historical += 1;
      }
      detail.push({
        observationKey: line?.observationKey,
        class: quantity == null ? "invalid_quantity" : "invalid_unit_or_conversion",
        lineCost: null,
        historicalLineCost: null,
      });
      continue;
    }

    if (cost.class === "historical_source_observed_unpriced") {
      missing += 1;
      historical += 1;
      detail.push({
        observationKey: line.observationKey,
        class: cost.class,
        lineCost: null,
        historicalLineCost: null,
      });
      continue;
    }

    if (cost.class === "missing" || cost.class === "invalid_approved_cost" || cost.class === "invalid_historical_cost" || cost.value == null) {
      missing += 1;
      if (cost.class === "invalid_approved_cost" || cost.class === "invalid_historical_cost") invalid += 1;
      detail.push({ observationKey: line.observationKey, class: cost.class, lineCost: null, reason: cost.reason || null });
      continue;
    }

    const unmapped = !line?.ingredientIdentity
      || line?.mappingStatus === "unresolved"
      || (line?.nacIngredientIdentityStatus != null && line.nacIngredientIdentityStatus !== "VERIFIED");

    if (cost.usableForOperationalFoodCost) {
      if (unmapped) {
        invalid += 1;
        missing += 1;
        detail.push({
          observationKey: line.observationKey,
          class: "unresolved_mapping",
          lineCost: null,
          reason: "unresolved_ingredient_mapping",
        });
        continue;
      }
      if (approvedCurrency && approvedCurrency !== cost.currency) {
        invalid += 1;
        missing += 1;
        detail.push({
          observationKey: line.observationKey,
          class: "currency_mismatch",
          lineCost: null,
          reason: "currency_mismatch",
        });
        continue;
      }
      approvedCurrency = cost.currency;
      let convertedQuantity;
      try {
        convertedQuantity = Number(
          convertToCanonicalQuantity({
            quantity: String(quantity),
            originalUnit: normalizedLineUnit,
            canonicalUnit: cost.unit,
          }).canonicalQuantity,
        );
      } catch {
        invalid += 1;
        missing += 1;
        detail.push({
          observationKey: line.observationKey,
          class: "incompatible_unit",
          lineCost: null,
        });
        continue;
      }
      const lineCost = convertedQuantity * Number(cost.value);
      if (!Number.isFinite(lineCost) || lineCost < 0) {
        invalid += 1;
        missing += 1;
        detail.push({ observationKey: line.observationKey, class: "invalid", lineCost: null });
        continue;
      }
      approved += 1;
      foodCost += lineCost;
      detail.push({
        observationKey: line.observationKey,
        class: cost.class,
        confidence: cost.confidence,
        currency: cost.currency,
        lineCost,
        historicalLineCost: null,
      });
      continue;
    }

    historical += 1;
    if (cost.class === "historical_source_observed") {
      // Source observed ingredient_cost is an unapproved line-level field with null currency/basis;
      // never multiply it as a unit price.
      detail.push({
        observationKey: line.observationKey,
        class: cost.class,
        confidence: cost.confidence,
        lineCost: null,
        historicalLineCost: null,
        observedLineCost: Number(cost.value),
      });
      continue;
    }

    // historical_purchase: multiply only if priceUnit is compatible with line.unit; never operational.
    let historicalLineCost = null;
    if (cost.normalizedPriceUnit && areUnitsCompatible(normalizedLineUnit, cost.normalizedPriceUnit)) {
      try {
        const convertedQuantity = Number(
          convertToCanonicalQuantity({
            quantity: String(quantity),
            originalUnit: normalizedLineUnit,
            canonicalUnit: cost.normalizedPriceUnit,
          }).canonicalQuantity,
        );
        const computed = convertedQuantity * Number(cost.value);
        if (Number.isFinite(computed) && computed >= 0) historicalLineCost = computed;
      } catch {
        historicalLineCost = null;
      }
    }
    detail.push({
      observationKey: line.observationKey,
      class: cost.class,
      confidence: cost.confidence,
      currency: cost.currency,
      lineCost: null,
      historicalLineCost,
    });
  }

  const hasNestedBlockers = Array.isArray(nestedBlockers) && nestedBlockers.length > 0;
  const allApproved = approved > 0
    && missing === 0
    && invalid === 0
    && historical === 0
    && approved === lines.length
    && !hasNestedBlockers
    && Number.isFinite(foodCost);

  return {
    operationalFoodCost: allApproved ? foodCost : null,
    currency: allApproved ? approvedCurrency : null,
    historicalEstimateOnly: historical > 0,
    blockedByNested: hasNestedBlockers,
    missingCosts: missing,
    invalidLines: invalid,
    approvedLineCosts: approved,
    foodCostPercentage: null,
    detail,
  };
}

export function foodCostPercentage({ foodCost, sellPrice } = {}) {
  const cost = parseNonNegativeNumber(foodCost);
  const price = parseNonNegativeNumber(sellPrice, { allowZero: false });
  if (cost == null || price == null) return null;
  const pct = (cost / price) * 100;
  return Number.isFinite(pct) ? pct : null;
}

/**
 * Nested preparation costs stay historical unless every child carries an approved current cost.
 */
export function nestedPreparationCost({
  childCosts = [],
  branchId = "khobar",
  yieldPercent = null,
  outputQuantity = null,
  asOfDate = null,
} = {}) {
  if (branchId !== "khobar") {
    return {
      branchId,
      operationalFoodCost: null,
      historicalEstimateOnly: false,
      missingCosts: Array.isArray(childCosts) ? childCosts.length : 0,
      reason: "branch_isolated",
      provenance: "none",
      confidence: "none",
    };
  }
  if (!Array.isArray(childCosts) || childCosts.length === 0) {
    return {
      branchId,
      operationalFoodCost: null,
      historicalEstimate: null,
      historicalEstimateOnly: false,
      missingCosts: 0,
      approvedLineCosts: 0,
      foodCostPercentage: null,
      reason: "empty_child_costs",
      provenance: "missing",
      confidence: "none",
    };
  }
  let yieldScale = 1;
  if (yieldPercent != null) {
    const pct = parseNonNegativeNumber(yieldPercent, { allowZero: false });
    if (pct == null || pct > 100) {
      return {
        branchId,
        operationalFoodCost: null,
        historicalEstimate: null,
        historicalEstimateOnly: false,
        missingCosts: childCosts.length,
        approvedLineCosts: 0,
        foodCostPercentage: null,
        reason: "invalid_yield",
        provenance: "missing",
        confidence: "none",
      };
    }
    yieldScale *= 100 / pct;
  }
  if (outputQuantity != null) {
    const outQty = parseNonNegativeNumber(outputQuantity, { allowZero: false });
    if (outQty == null) {
      return {
        branchId,
        operationalFoodCost: null,
        historicalEstimate: null,
        historicalEstimateOnly: false,
        missingCosts: childCosts.length,
        approvedLineCosts: 0,
        foodCostPercentage: null,
        reason: "invalid_output_quantity",
        provenance: "missing",
        confidence: "none",
      };
    }
    yieldScale /= outQty;
  }

  let missing = 0;
  let invalid = 0;
  let historical = 0;
  let approved = 0;
  let approvedTotal = 0;
  let historicalTotal = 0;
  let approvedCurrency = null;

  for (const child of childCosts) {
    if (!child || typeof child !== "object") {
      missing += 1;
      invalid += 1;
      continue;
    }
    let childQty = 1;
    if (child.quantity !== undefined) {
      childQty = parseNonNegativeNumber(child.quantity, { allowZero: false });
      if (childQty == null) {
        missing += 1;
        invalid += 1;
        continue;
      }
    }
    const classified = classifyEvidenceCost({
      ...child,
      branchId,
      lineUnit: child.unit ?? null,
      asOfDate,
    });
    if (classified.class === "missing" || classified.class === "invalid_approved_cost" || classified.class === "invalid_historical_cost" || classified.class === "historical_source_observed_unpriced" || classified.value == null) {
      missing += 1;
      if (classified.class === "invalid_approved_cost" || classified.class === "invalid_historical_cost") invalid += 1;
      if (classified.class === "historical_source_observed_unpriced") historical += 1;
      continue;
    }
    const amount = parseNonNegativeNumber(classified.value);
    if (amount == null) {
      missing += 1;
      invalid += 1;
      continue;
    }
    if (classified.usableForOperationalFoodCost) {
      if (approvedCurrency && approvedCurrency !== classified.currency) {
        missing += 1;
        invalid += 1;
        continue;
      }
      approvedCurrency = classified.currency;
      let effectiveQty = childQty;
      if (child.unit != null) {
        try {
          effectiveQty = Number(
            convertToCanonicalQuantity({
              quantity: String(childQty),
              originalUnit: normalizeMeasurementUnit(child.unit),
              canonicalUnit: classified.unit,
            }).canonicalQuantity,
          );
        } catch {
          missing += 1;
          invalid += 1;
          continue;
        }
      }
      const lineTotal = effectiveQty * amount;
      if (!Number.isFinite(lineTotal) || lineTotal < 0) {
        missing += 1;
        invalid += 1;
        continue;
      }
      approved += 1;
      approvedTotal += lineTotal;
    } else {
      historical += 1;
      if (classified.class !== "historical_source_observed") {
        historicalTotal += childQty * amount;
      } else {
        historicalTotal += amount;
      }
    }
  }

  const allApproved = approved > 0
    && missing === 0
    && invalid === 0
    && historical === 0
    && approved === childCosts.length;
  const scaledOperational = allApproved ? approvedTotal * yieldScale : null;

  return {
    branchId,
    operationalFoodCost: scaledOperational != null && Number.isFinite(scaledOperational) ? scaledOperational : null,
    currency: allApproved ? approvedCurrency : null,
    historicalEstimate: historical > 0 ? historicalTotal : null,
    historicalEstimateOnly: historical > 0,
    missingCosts: missing,
    invalidLines: invalid,
    approvedLineCosts: approved,
    foodCostPercentage: null,
    provenance: allApproved ? "approved_current" : historical > 0 ? "historical_evidence" : "missing",
    confidence: allApproved ? "approved" : historical > 0 ? "historical" : "none",
  };
}

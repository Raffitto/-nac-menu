import { compareDecimal, divideDecimal, subtractDecimal } from "../inventoryIntelligence";
import { COST_PROVENANCE } from "./contracts";
import { PACK_STATUS } from "./contracts";

function isNonNegativeDecimal(value) {
  if (value == null || typeof value === "boolean" || typeof value === "object") return false;
  const raw = String(value).trim();
  if (!raw) return false;
  try {
    return compareDecimal(raw, "0") >= 0;
  } catch {
    return false;
  }
}

/**
 * Canonical food cost is ex-VAT / normalized base quantity.
 * Missing price or quantity stays UNKNOWN — never zero.
 */
export function normalizePurchaseCost({
  exVatLineValue = null,
  lineTotal = null,
  taxAmount = null,
  normalizedQuantity = null,
  normalizedUnit = null,
  packStatus = PACK_STATUS.OK,
} = {}) {
  if (packStatus && packStatus !== PACK_STATUS.OK) {
    return {
      value: null,
      unit: normalizedUnit,
      status: packStatus,
      provenance: COST_PROVENANCE.PACK_ASSUMED,
    };
  }

  const exVat = resolveExVat({ exVatLineValue, lineTotal, taxAmount });
  if (exVat === "INVALID") {
    return { value: null, unit: normalizedUnit, status: "INVALID_PRICE", provenance: COST_PROVENANCE.UNKNOWN };
  }
  if (exVat == null) {
    return { value: null, unit: normalizedUnit, status: "MISSING_PRICE", provenance: COST_PROVENANCE.UNKNOWN };
  }
  if (normalizedQuantity == null || String(normalizedQuantity).trim() === "") {
    return { value: null, unit: normalizedUnit, status: "MISSING_QUANTITY", provenance: COST_PROVENANCE.UNKNOWN };
  }
  if (!isNonNegativeDecimal(normalizedQuantity) || compareDecimal(String(normalizedQuantity), "0") <= 0) {
    return { value: null, unit: normalizedUnit, status: "INVALID_QUANTITY", provenance: COST_PROVENANCE.UNKNOWN };
  }

  return {
    value: divideDecimal(exVat, String(normalizedQuantity), 8),
    unit: normalizedUnit,
    exVatValue: String(exVat),
    normalizedQuantity: String(normalizedQuantity),
    status: "OK",
    provenance: COST_PROVENANCE.EXPLICIT_PACK,
    basis: "ex_vat",
  };
}

function resolveExVat({ exVatLineValue, lineTotal, taxAmount }) {
  if (exVatLineValue != null && String(exVatLineValue).trim() !== "") {
    return isNonNegativeDecimal(exVatLineValue) ? String(exVatLineValue).trim() : "INVALID";
  }
  if (lineTotal == null || String(lineTotal).trim() === "") return null;
  if (!isNonNegativeDecimal(lineTotal)) return "INVALID";
  if (taxAmount == null || String(taxAmount).trim() === "") return String(lineTotal).trim();
  if (!isNonNegativeDecimal(taxAmount)) return "INVALID";
  try {
    const diff = subtractDecimal(String(lineTotal).trim(), String(taxAmount).trim());
    return compareDecimal(diff, "0") >= 0 ? diff : "INVALID";
  } catch {
    return "INVALID";
  }
}

export function weightedAverageCost(purchases = []) {
  let valueSum = 0;
  let qtySum = 0;
  for (const row of purchases || []) {
    const qty = Number(row?.normalizedQuantity);
    const rawCost = row?.unitCost ?? row?.canonicalUnitCost;
    if (rawCost == null || rawCost === "" || typeof rawCost === "boolean" || typeof row?.normalizedQuantity === "boolean") {
      return { value: null, status: "INVALID_INPUT", method: "weighted_average" };
    }
    const unitCost = Number(rawCost);
    if (!Number.isFinite(qty) || qty < 0 || !Number.isFinite(unitCost) || unitCost < 0) {
      return { value: null, status: "INVALID_INPUT", method: "weighted_average" };
    }
    if (qty === 0) continue;
    valueSum += unitCost * qty;
    qtySum += qty;
  }
  if (!qtySum) {
    return { value: null, status: "UNKNOWN", method: "weighted_average" };
  }
  return {
    value: String(valueSum / qtySum),
    quantity: String(qtySum),
    status: "OK",
    method: "weighted_average",
  };
}

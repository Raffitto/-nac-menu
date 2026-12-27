/**
 * Cash-Up vs Foodics reconciliation on post-discount Ex-VAT.
 * Stored commerce_reconciliation.foodics_sales remains the historical audit figure
 * and is never overwritten.
 */

import {
  VAT_DIVISOR,
  exVatNetSales,
  isCompletedOrder,
  roundSar,
  toFiniteNumber,
} from "./canonicalSalesBasis";

export const DEC22_COMP_ORDER = Object.freeze({
  id: "bd53937e-2e87-471e-a8c8-4567fc007268",
  business_date: "2026-12-22",
  subtotal: 60,
  discount: 69,
  net_sales: 0,
  status: "completed",
});

export function dailyPostDiscountExVat(orders) {
  const byDate = new Map();
  for (const row of orders || []) {
    if (!isCompletedOrder(row)) continue;
    const date = String(row.business_date || "").slice(0, 10);
    const exVat = exVatNetSales(row.net_sales);
    if (!date || exVat === null) continue;
    byDate.set(date, roundSar((byDate.get(date) || 0) + exVat));
  }
  return byDate;
}

export function historicalFoodicsVariance(cashUpSales, storedFoodicsSales) {
  const cash = toFiniteNumber(cashUpSales);
  const stored = toFiniteNumber(storedFoodicsSales);
  if (cash === null || stored === null) return null;
  return roundSar(cash - stored);
}

export function enrichReconciliationRows(reconRows, orders) {
  const daily = dailyPostDiscountExVat(orders);
  return (reconRows || []).map((row) => {
    const date = String(row.business_date || "").slice(0, 10);
    const cash = toFiniteNumber(row.cash_up_sales);
    const stored = toFiniteNumber(row.foodics_sales);
    const currentFoodics = daily.has(date) ? daily.get(date) : null;
    const historicalVariance = historicalFoodicsVariance(cash, stored);
    const currentVariance = cash !== null && currentFoodics !== null
      ? roundSar(cash - currentFoodics)
      : null;
    const currentPct = currentFoodics && currentVariance !== null
      ? roundSar((currentVariance / currentFoodics) * 100)
      : null;
    const historicalNote = date === "2026-12-22"
      ? "Historical audit: stored foodics_sales used pre-discount subtotal. Order bd53937e-2e87-471e-a8c8-4567fc007268 was a 100% gross comp (subtotal 60.00, discount 69.00, net_sales 0.00). Original SAR 60.00 variance is preserved. Current comparison uses post-discount Ex-VAT (net_sales / 1.15)."
      : (historicalVariance !== null && currentVariance !== null && historicalVariance !== currentVariance
        ? "Historical stored foodics_sales is preserved. Current comparison uses post-discount Ex-VAT."
        : null);

    return {
      ...row,
      stored_foodics_sales: stored,
      historical_foodics_sales: stored,
      historical_absolute_difference: toFiniteNumber(row.absolute_difference) ?? historicalVariance,
      historical_percentage_difference: toFiniteNumber(row.percentage_difference),
      post_discount_ex_vat: currentFoodics,
      foodics_sales: currentFoodics !== null ? currentFoodics : stored,
      absolute_difference: currentVariance !== null ? currentVariance : row.absolute_difference,
      percentage_difference: currentPct !== null ? currentPct : row.percentage_difference,
      comparison_basis: currentFoodics !== null ? "post_discount_ex_vat" : "stored_foodics_sales",
      audit_note: historicalNote,
      vat_divisor: VAT_DIVISOR,
    };
  });
}

export function dec22CompOrderExVat() {
  return exVatNetSales(DEC22_COMP_ORDER.net_sales);
}

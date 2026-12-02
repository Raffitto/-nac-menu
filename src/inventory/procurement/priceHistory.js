function nonNegativeFinite(value) {
  if (value == null || typeof value === "boolean" || typeof value === "object") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function summarizePriceHistory({ history = [], branchId = null, now = new Date() } = {}) {
  const rows = (history || [])
    .filter((row) => !branchId || (row.branch_id || row.branchId) === branchId)
    .filter((row) => nonNegativeFinite(row.canonical_unit_cost ?? row.canonicalUnitCost) != null)
    .sort((a, b) => new Date(at(b)).getTime() - new Date(at(a)).getTime());
  const latest = rows[0] || null;
  const previous = rows[1] || null;
  const latestValue = latest ? nonNegativeFinite(latest.canonical_unit_cost ?? latest.canonicalUnitCost) : null;
  const previousValue = previous ? nonNegativeFinite(previous.canonical_unit_cost ?? previous.canonicalUnitCost) : null;
  const change = latestValue != null && previousValue != null
    ? {
      absolute: String(latestValue - previousValue),
      percent: previousValue === 0 ? null : String(((latestValue - previousValue) / previousValue) * 100),
    }
    : { absolute: null, percent: null };

  let totalQty = 0;
  let qtyValid = rows.length > 0;
  for (const row of rows) {
    const qty = nonNegativeFinite(row.canonical_quantity ?? row.canonicalQuantity);
    if (qty == null) {
      qtyValid = false;
      break;
    }
    totalQty += qty;
  }

  return {
    latest: latest
      ? { value: String(latestValue), effectiveAt: at(latest), invoiceId: latest.invoice_id || latest.invoiceId || null, supplierId: latest.supplier_id || latest.supplierId || null }
      : null,
    previous: previous ? { value: String(previousValue), effectiveAt: at(previous) } : null,
    change,
    windows: {
      d7: windowSpend(rows, now, 7),
      d30: windowSpend(rows, now, 30),
      d90: windowSpend(rows, now, 90),
    },
    purchaseCount: rows.length,
    quantityPurchased: qtyValid ? totalQty : null,
  };
}

function at(row) {
  return row.effective_at || row.effectiveAt || row.purchase_date || null;
}

function windowSpend(rows, now, days) {
  const start = now.getTime() - days * 24 * 60 * 60 * 1000;
  const slice = rows.filter((row) => new Date(at(row)).getTime() >= start);
  if (!slice.length) return { status: "UNKNOWN", count: 0, spend: null };
  let spend = 0;
  for (const row of slice) {
    const qty = nonNegativeFinite(row.canonical_quantity ?? row.canonicalQuantity);
    const cost = nonNegativeFinite(row.canonical_unit_cost ?? row.canonicalUnitCost);
    if (qty == null || cost == null) {
      return { status: "UNKNOWN", count: slice.length, spend: null };
    }
    spend += qty * cost;
  }
  return Number.isFinite(spend)
    ? { status: "OK", count: slice.length, spend: String(spend) }
    : { status: "UNKNOWN", count: slice.length, spend: null };
}

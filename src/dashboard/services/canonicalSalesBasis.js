/**
 * Canonical NAC sales basis for Overview, Intelligence, Weekly Reports,
 * Finance Center, and Print Center.
 *
 * Primary revenue is Ex-VAT Net Sales from completed Foodics/commerce orders:
 *   net_sales / 1.15  ===  subtotal - (discount / 1.15)
 * Gross collected sales remain VAT-inclusive `net_sales`.
 * True 15% VAT is `net_sales - (net_sales / 1.15)`, never a raw `tax` sum.
 * Open orders are operational alerts only and never enter revenue, orders, or covers.
 */

export const VAT_RATE = 0.15;
export const VAT_DIVISOR = 1.15;
export const COMPLETED_STATUS = "completed";
export const OPEN_STATUS = "open";

export const SALES_BASIS = Object.freeze({
  primary: "ex_vat_net",
  primaryLabel: "Ex-VAT Net",
  grossLabel: "VAT-Inclusive Gross",
  vatLabel: "15% VAT",
  completedFilter: "status = 'completed'",
});

export function roundSar(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeOrderStatus(status) {
  return String(status || "").trim().toLowerCase();
}

export function isCompletedOrder(rowOrStatus) {
  const status = typeof rowOrStatus === "object" && rowOrStatus
    ? rowOrStatus.status
    : rowOrStatus;
  return normalizeOrderStatus(status) === COMPLETED_STATUS;
}

export function isOpenOrder(rowOrStatus) {
  const status = typeof rowOrStatus === "object" && rowOrStatus
    ? rowOrStatus.status
    : rowOrStatus;
  return normalizeOrderStatus(status) === OPEN_STATUS;
}

export function isVoidedOrder(rowOrStatus) {
  const status = normalizeOrderStatus(
    typeof rowOrStatus === "object" && rowOrStatus ? rowOrStatus.status : rowOrStatus,
  );
  return status === "voided" || status === "cancelled" || status === "canceled" || status === "void";
}

export function grossCollectedSales(netSales) {
  return roundSar(netSales);
}

export function exVatNetSales(netSales) {
  const gross = toFiniteNumber(netSales);
  if (gross === null) return null;
  return roundSar(gross / VAT_DIVISOR);
}

export function trueVatAmount(netSales) {
  const gross = toFiniteNumber(netSales);
  if (gross === null) return null;
  const exVat = gross / VAT_DIVISOR;
  return roundSar(gross - exVat);
}

export function discountExVat(discount) {
  const n = toFiniteNumber(discount);
  if (n === null) return null;
  return roundSar(n / VAT_DIVISOR);
}

export function exVatFromSubtotalAndDiscount(subtotal, discount) {
  const sub = toFiniteNumber(subtotal);
  const disc = toFiniteNumber(discount) ?? 0;
  if (sub === null) return null;
  return roundSar(sub - disc / VAT_DIVISOR);
}

export function toHalalas(value) {
  const n = toFiniteNumber(value);
  if (n === null) return null;
  return Math.round(n * 100);
}

export function fromHalalas(minor) {
  if (minor === null || minor === undefined) return null;
  const n = toFiniteNumber(minor);
  if (n === null) return null;
  return n / 100;
}

export function exVatMinorFromGrossMinor(grossMinor) {
  if (grossMinor === null || grossMinor === undefined) return null;
  const n = toFiniteNumber(grossMinor);
  if (n === null) return null;
  return Math.round(n / VAT_DIVISOR);
}

export function vatMinorFromGrossMinor(grossMinor) {
  if (grossMinor === null || grossMinor === undefined) return null;
  const n = toFiniteNumber(grossMinor);
  if (n === null) return null;
  return n - exVatMinorFromGrossMinor(n);
}

function emptyCanonicalTotals() {
  return {
    completedOrders: 0,
    covers: 0,
    grossSales: 0,
    exVatNetSales: 0,
    vatAmount: 0,
    discountVatInc: 0,
    discountExVat: 0,
    openOrders: 0,
    openCovers: 0,
    openGrossSales: 0,
    zeroValueCompletedOrders: 0,
    zeroValueCompleted: [],
    byDate: new Map(),
    byWeekday: new Map(),
    byOrderType: new Map(),
  };
}

function weekdayName(isoDate) {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const d = new Date(String(isoDate).slice(0, 10) + "T12:00:00Z");
  if (!Number.isFinite(d.getTime())) return null;
  return names[d.getUTCDay()];
}

/**
 * Aggregate commerce_orders rows onto the canonical completed / Ex-VAT basis.
 * Missing numeric fields stay out of sums only when the row itself is unusable;
 * a verified 0 net_sales completed order is counted as a zero-value completed order.
 */
export function aggregateCanonicalSales(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      reason: "No live commerce_orders rows returned for the selected window.",
      completedOrders: null,
      covers: null,
      grossSales: null,
      exVatNetSales: null,
      vatAmount: null,
      discountVatInc: null,
      discountExVat: null,
      avgTicket: null,
      avgGuest: null,
      openOrders: null,
      openCovers: null,
      openGrossSales: null,
      zeroValueCompletedOrders: null,
      zeroValueCompleted: [],
      dailySeries: [],
      weekdayBreakdown: [],
      orderTypeBreakdown: [],
      earliestDate: null,
      latestDate: null,
      rowCount: 0,
    };
  }

  const totals = emptyCanonicalTotals();

  for (const row of rows) {
    const dateKey = String(row.business_date || "").slice(0, 10);
    if (!dateKey) continue;

    if (isOpenOrder(row)) {
      totals.openOrders += 1;
      totals.openCovers += toFiniteNumber(row.covers) ?? 0;
      totals.openGrossSales += toFiniteNumber(row.net_sales) ?? 0;
      continue;
    }

    if (!isCompletedOrder(row)) continue;

    const gross = toFiniteNumber(row.net_sales);
    const covers = toFiniteNumber(row.covers);
    const discount = toFiniteNumber(row.discount) ?? 0;
    if (gross === null) continue;

    totals.completedOrders += 1;
    totals.covers += covers ?? 0;
    totals.grossSales += gross;
    totals.discountVatInc += discount;
    if (gross === 0) {
      totals.zeroValueCompletedOrders += 1;
      totals.zeroValueCompleted.push({
        businessDate: dateKey,
        sourceOrderId: row.source_order_id || null,
        covers: covers ?? 0,
        discount,
        subtotal: toFiniteNumber(row.subtotal),
        tax: toFiniteNumber(row.tax),
      });
    }

    const day = totals.byDate.get(dateKey) || {
      date: dateKey,
      grossSales: 0,
      covers: 0,
      orders: 0,
      discountVatInc: 0,
    };
    day.grossSales += gross;
    day.covers += covers ?? 0;
    day.orders += 1;
    day.discountVatInc += discount;
    totals.byDate.set(dateKey, day);

    const weekday = weekdayName(dateKey);
    if (weekday) {
      const wd = totals.byWeekday.get(weekday) || { weekday, grossSales: 0, covers: 0, orders: 0 };
      wd.grossSales += gross;
      wd.covers += covers ?? 0;
      wd.orders += 1;
      totals.byWeekday.set(weekday, wd);
    }

    const orderType = String(row.order_type || "unknown").trim() || "unknown";
    const ot = totals.byOrderType.get(orderType) || { orderType, grossSales: 0, covers: 0, orders: 0 };
    ot.grossSales += gross;
    ot.covers += covers ?? 0;
    ot.orders += 1;
    totals.byOrderType.set(orderType, ot);
  }

  if (totals.completedOrders === 0 && totals.openOrders === 0) {
    return {
      status: "unavailable",
      reason: "No completed orders in the selected window.",
      completedOrders: null,
      covers: null,
      grossSales: null,
      exVatNetSales: null,
      vatAmount: null,
      discountVatInc: null,
      discountExVat: null,
      avgTicket: null,
      avgGuest: null,
      openOrders: 0,
      openCovers: 0,
      openGrossSales: 0,
      zeroValueCompletedOrders: 0,
      zeroValueCompleted: [],
      dailySeries: [],
      weekdayBreakdown: [],
      orderTypeBreakdown: [],
      earliestDate: null,
      latestDate: null,
      rowCount: rows.length,
    };
  }

  const dailySeries = Array.from(totals.byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const grossSales = roundSar(d.grossSales);
      const exVat = exVatNetSales(grossSales);
      return {
        date: d.date,
        grossSales,
        netSales: exVat,
        exVatNetSales: exVat,
        vatAmount: trueVatAmount(grossSales),
        covers: Math.round(d.covers),
        orders: d.orders,
        discountVatInc: roundSar(d.discountVatInc),
        avgCheck: d.orders > 0 ? roundSar(exVat / d.orders) : null,
      };
    });

  const grossSales = roundSar(totals.grossSales);
  const exVat = totals.completedOrders === 0 ? 0 : exVatNetSales(grossSales);
  const vatAmount = totals.completedOrders === 0 ? 0 : trueVatAmount(grossSales);
  const covers = Math.round(totals.covers);

  return {
    status: totals.completedOrders > 0 ? "live" : "unavailable",
    reason: totals.completedOrders > 0 ? null : "No completed orders in the selected window.",
    completedOrders: totals.completedOrders,
    covers,
    grossSales,
    exVatNetSales: exVat,
    vatAmount,
    discountVatInc: roundSar(totals.discountVatInc),
    discountExVat: discountExVat(totals.discountVatInc),
    avgTicket: totals.completedOrders > 0 ? roundSar(exVat / totals.completedOrders) : null,
    avgGuest: covers > 0 ? roundSar(exVat / covers) : null,
    openOrders: totals.openOrders,
    openCovers: Math.round(totals.openCovers),
    openGrossSales: roundSar(totals.openGrossSales),
    zeroValueCompletedOrders: totals.zeroValueCompletedOrders,
    zeroValueCompleted: totals.zeroValueCompleted,
    dailySeries,
    weekdayBreakdown: Array.from(totals.byWeekday.values()).map((row) => ({
      ...row,
      grossSales: roundSar(row.grossSales),
      exVatNetSales: exVatNetSales(row.grossSales),
    })),
    orderTypeBreakdown: Array.from(totals.byOrderType.values()).map((row) => ({
      ...row,
      grossSales: roundSar(row.grossSales),
      exVatNetSales: exVatNetSales(row.grossSales),
    })),
    earliestDate: dailySeries[0]?.date || null,
    latestDate: dailySeries[dailySeries.length - 1]?.date || null,
    rowCount: rows.length,
    basis: SALES_BASIS,
  };
}

/** Select the exact consecutive calendar dates ending at the requested anchor.
 * A missing date is not a zero or a reason to pull an older trading day into
 * the window. This keeps week-over-week comparisons aligned with the UI date.
 */
function exactTrailingDates(dailySeries, count, endDate) {
  const series = Array.isArray(dailySeries) ? dailySeries : [];
  const end = endDate || series[series.length - 1]?.date;
  if (!Number.isInteger(count) || count < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(end || "")) return null;
  const cursor = new Date(end + "T12:00:00Z");
  if (!Number.isFinite(cursor.getTime()) || cursor.toISOString().slice(0, 10) !== end) return null;
  const byDate = new Map();
  for (const row of series) {
    if (byDate.has(row?.date)) byDate.set(row.date, null);
    else byDate.set(row?.date, row);
  }
  const exact = [];
  for (let offset = 0; offset < count; offset += 1) {
    const date = cursor.toISOString().slice(0, 10);
    const row = byDate.get(date);
    if (!row || toFiniteNumber(row.exVatNetSales) === null) return null;
    exact.unshift(row);
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return exact;
}

export function compareWindowTotals(dailySeries, currentDays, priorDays, endDate) {
  const series = exactTrailingDates(dailySeries, currentDays + priorDays, endDate);
  if (!series) return { current: null, prior: null, deltaPct: null };
  const current = series.slice(-currentDays);
  const prior = series.slice(0, priorDays);
  const sum = (rows, key) => rows.reduce((acc, row) => acc + (toFiniteNumber(row[key]) ?? 0), 0);
  const currentExVat = roundSar(sum(current, "exVatNetSales"));
  const priorExVat = roundSar(sum(prior, "exVatNetSales"));
  const deltaPct = priorExVat === 0 ? null : roundSar(((currentExVat - priorExVat) / Math.abs(priorExVat)) * 100);
  return {
    current: {
      exVatNetSales: currentExVat,
      covers: sum(current, "covers"),
      orders: sum(current, "orders"),
    },
    prior: {
      exVatNetSales: priorExVat,
      covers: sum(prior, "covers"),
      orders: sum(prior, "orders"),
    },
    deltaPct,
  };
}

export function fourWeekNorm(dailySeries, endDate) {
  const series = exactTrailingDates(dailySeries, 28, endDate);
  if (!series) return { currentWeek: null, norm: null, deltaPct: null };
  const current = series.slice(-7);
  const prior = series.slice(-28, -7);
  const currentExVat = roundSar(current.reduce((s, r) => s + (toFiniteNumber(r.exVatNetSales) ?? 0), 0));
  const priorExVat = prior.reduce((s, r) => s + (toFiniteNumber(r.exVatNetSales) ?? 0), 0);
  const norm = roundSar(priorExVat / 3);
  const deltaPct = !norm ? null : roundSar(((currentExVat - norm) / Math.abs(norm)) * 100);
  return { currentWeek: currentExVat, norm, deltaPct };
}

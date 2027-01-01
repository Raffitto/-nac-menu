/**
 * Executive chart series derived only from canonical commercial / wastage sources.
 * Missing inputs stay null — never coerced to zero.
 */

import { finiteOrNull } from "../components/charts/enterpriseChartMath";

export function channelMixFromOrders(orders) {
  const rows = Array.isArray(orders?.orderTypeBreakdown) ? orders.orderTypeBreakdown : [];
  if (orders?.status !== "live" || !rows.length) return [];
  return rows
    .map((row) => ({
      label: String(row.orderType || "unknown"),
      value: finiteOrNull(row.exVatNetSales),
    }))
    .filter((row) => row.value !== null);
}

export function paymentMixFromFacts(facts) {
  if (!Array.isArray(facts) || !facts.length) return [];
  const byMethod = new Map();
  for (const fact of facts) {
    const method = String(fact?.dimensions?.method || fact?.dimensions?.payment_method || "").trim();
    const value = finiteOrNull(fact?.metric_value ?? fact?.metricValue);
    if (!method || value === null) continue;
    byMethod.set(method, (byMethod.get(method) || 0) + value);
  }
  return [...byMethod.entries()].map(([label, value]) => ({ label, value }));
}

export function wastageShareOfSales({ wastageValue, netSales } = {}) {
  const waste = finiteOrNull(wastageValue);
  const sales = finiteOrNull(netSales);
  if (waste === null || sales === null || sales === 0) return null;
  return (waste / sales) * 100;
}

export function wastageDepartmentBreakdown(stock) {
  if (!stock) {
    return { boh: null, bar: null, source: null };
  }
  if (stock.wastage?.status === "unavailable" || stock.status === "unavailable") {
    return { boh: null, bar: null, source: stock.source || null };
  }
  const john = stock.john || {};
  const count = (keys) => {
    const rows = keys.flatMap((key) => (Array.isArray(john[key]) ? john[key] : []));
    if (!stock.source && !rows.length) return null;
    if (!rows.length && stock.source !== "v3_wastage_workbook") return null;
    return rows.length;
  };
  const boh = count(["boh_menu_waste", "boh_production_waste", "boh_raw_waste"]);
  const bar = count(["bar_products_waste", "bar_production_waste", "bar_raw_waste"]);
  if (boh === null && bar === null) {
    return { boh: null, bar: null, source: stock.source || null };
  }
  return { boh, bar, source: stock.source || null };
}

export function wastageKpiMeta({ coverage, split } = {}) {
  const value = coverage?.wastage?.value;
  if (value == null) {
    return coverage?.wastage?.state === "stale" ? "Awaiting wastage sync" : "No connected wastage feed";
  }
  const boh = split?.boh;
  const bar = split?.bar;
  if (boh == null && bar == null) {
    return "No connected wastage feed";
  }
  return "BOH " + (boh == null ? "Unavailable" : boh) + " · Bar " + (bar == null ? "Unavailable" : bar);
}

export function periodComparison(orders) {
  const wow = orders?.wow;
  if (!wow || wow.current == null || wow.prior == null) {
    return {
      current: finiteOrNull(wow?.current?.exVatNetSales ?? wow?.current),
      prior: finiteOrNull(wow?.prior?.exVatNetSales ?? wow?.prior),
      deltaPct: finiteOrNull(wow?.deltaPct ?? orders?.deltas?.netSalesPct),
    };
  }
  return {
    current: finiteOrNull(wow.current.exVatNetSales ?? wow.current.netSales ?? wow.current),
    prior: finiteOrNull(wow.prior.exVatNetSales ?? wow.prior.netSales ?? wow.prior),
    deltaPct: finiteOrNull(wow.deltaPct),
  };
}

export function branchComparisonRows(snapshotsByBranch) {
  return Object.entries(snapshotsByBranch || {}).map(([branchId, snapshot]) => {
    const orders = snapshot?.orders;
    const live = orders?.status === "live";
    return {
      branchId,
      netSales: live ? finiteOrNull(orders.netSales) : null,
      covers: live ? finiteOrNull(orders.covers) : null,
      orderCount: live ? finiteOrNull(orders.orderCount) : null,
      avgTicket: live ? finiteOrNull(orders.avgTicket) : null,
      latestDate: orders?.latestDate || null,
      status: live ? orders.windowCoverage?.complete === false ? "partial" : "live" : "unavailable",
      ...(orders?.windowCoverage ? {coverage: orders.windowCoverage} : {}),
    };
  });
}

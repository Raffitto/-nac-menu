import { calendarMenuRollup, calendarDatesBetween, readCalendarMenuReport } from "./calendarMenuRollup";
import { commercialBusinessDate } from "./commercialDateScope";
/**
 * Read-only Live Connected Commercial Data Layer (Phase 1 — Priority 5).
 *
 * Queries ONLY verified browser-readable production tables and SECURITY DEFINER RPCs:
 * - commerce_orders (authenticated SELECT + branch RLS)
 * - commerce_published_snapshots (authenticated SELECT + branch RLS)
 * - foodics_normalized_observations (authenticated SELECT + branch RLS)
 * - commerce_reconciliation (authenticated SELECT + branch RLS)
 * - commerce_dataset_freshness (authenticated SELECT + branch RLS)
 * - foodics_sync_state (authenticated SELECT + branch RLS)
 * - google_review_tracking_entries (authenticated SELECT + branch RLS)
 * - RPC get_bi_dashboard_from_rollup (SECURITY DEFINER, authenticated EXECUTE)
 *
 * NEVER queries service-role-only tables (menu_events_daily_rollup direct SELECT,
 * supernova_review_scans) from the browser, and NEVER synthesizes 0 for missing data.
 */

import { supabase } from "../../lib/supabase";
import { fetchDriveSyncStatus } from "../../lib/askNacVaultApi";
import {
  SALES_BASIS,
  aggregateCanonicalSales,
  compareWindowTotals,
  fourWeekNorm,
} from "./canonicalSalesBasis";
import { classifyDataState } from "./dataStateTaxonomy";
import { queryDeadline } from "./queryDeadline";
import { fetchAllPagedRows } from "./postgrestPagedQuery";
import { cachedDashboardQuery, cachedRpcQuery } from "./dashboardQueryCache";
import { assertDashboardSession, commercialCacheKey, dashboardSessionIdentity, readDashboardSession, DashboardAccountScopeError } from "./dashboardAccountScope";
import { enrichReconciliationRows } from "./cashUpReconciliation";

export const UNAVAILABLE_LABEL = "Unavailable";

const VERIFY_TOKEN_RE = /(?:^|[^a-z0-9])(verify|inv-ocr-verify|ocr-verify)(?:[^a-z0-9]|$)/i;

/**
 * Returns true if an inventory invoice/movement record is a verification/test artifact
 * that must be excluded from commercial & financial calculations.
 */
export function isVerifyTestRecord(row) {
  if (!row || typeof row !== "object") return false;
  const fields = [
    row.invoice_number,
    row.reference,
    row.reference_id,
    row.reference_code,
    row.batch_id,
    row.notes,
    row.source_ref,
    row.supplier_name,
    row.reason,
  ];
  return fields.some((value) => typeof value === "string" && VERIFY_TOKEN_RE.test(value));
}

export function filterOutVerifyRecords(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => !isVerifyTestRecord(row));
}

export function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function formatSarMetric(value, { decimals = 0 } = {}) {
  const n = toFiniteNumber(value);
  if (n === null) return UNAVAILABLE_LABEL;
  return (
    n.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }) + " SAR"
  );
}

export function formatCountMetric(value) {
  const n = toFiniteNumber(value);
  if (n === null) return UNAVAILABLE_LABEL;
  return Math.round(n).toLocaleString("en-US");
}

export function formatPercentMetric(value, { decimals = 2, signed = false } = {}) {
  const n = toFiniteNumber(value);
  if (n === null) return UNAVAILABLE_LABEL;
  const sign = signed && n > 0 ? "+" : "";
  return sign + n.toFixed(decimals) + "%";
}

function isoDateDaysAgo(anchorIsoDate, daysBack) {
  const anchor = anchorIsoDate ? new Date(anchorIsoDate + "T00:00:00Z") : new Date();
  anchor.setUTCDate(anchor.getUTCDate() - Math.max(0, daysBack));
  return anchor.toISOString().slice(0, 10);
}

function normalizeBranch(branchId) {
  const raw = String(branchId || "khobar").trim().toLowerCase();
  if (!raw || raw === "all" || raw === "network") return null;
  return raw;
}

async function safeQuery(label, runner) {
  try {
    const res = await queryDeadline(runner, label === "commerce_orders" ? 10000 : 3500);
    if (res?.truncated) throw new Error("Source row limit reached; results incomplete.");
    if (res && res.error) {
      return {
        ok: false,
        data: null,
        error: res.error.message || String(res.error),
        code: res.error.code || null,
        label,
      };
    }
    return {
      ok: true,
      data: res ? res.data : null,
      error: null,
      code: null,
      label,
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: err?.message || String(err),
      code: null,
      label,
    };
  }
}

function computeDeltaPct(current, previous) {
  const c = toFiniteNumber(current);
  const p = toFiniteNumber(previous);
  if (c === null || p === null || p === 0) return null;
  return ((c - p) / Math.abs(p)) * 100;
}

function sliceSeriesToWindow(dailySeries, windowDays) {
  if (!Array.isArray(dailySeries) || dailySeries.length === 0) return [];
  if (!windowDays || dailySeries.length <= windowDays) return dailySeries;
  return dailySeries.slice(-windowDays);
}

function aggregateCommerceOrders(rows, { windowDays = null, windowStart = null, windowEnd = null } = {}) {
  const canonical = aggregateCanonicalSales(rows);
  if (canonical.status !== "live") {
    return {
      status: "unavailable",
      reason: canonical.reason,
      netSales: null,
      grossSales: null,
      vatAmount: null,
      covers: null,
      orderCount: null,
      avgCheck: null,
      avgTicket: null,
      discountTotal: null,
      discountExVat: null,
      taxTotal: null,
      dailySeries: [],
      weekdayBreakdown: [],
      orderTypeBreakdown: [],
      latestDate: null,
      earliestDate: null,
      deltas: { netSalesPct: null, coversPct: null, avgCheckPct: null },
      wow: { current: null, prior: null, deltaPct: null },
      fourWeekNorm: { currentWeek: null, norm: null, deltaPct: null },
      openOrders: canonical.openOrders,
      openCovers: canonical.openCovers,
      zeroValueCompletedOrders: canonical.zeroValueCompletedOrders,
      zeroValueCompleted: canonical.zeroValueCompleted || [],
      rowCount: canonical.rowCount,
      basis: SALES_BASIS,
    };
  }

  const fullSeries = canonical.dailySeries;
  const dailySeries = windowStart && windowEnd
    ? fullSeries.filter((d) => d.date >= windowStart && d.date <= windowEnd)
    : sliceSeriesToWindow(fullSeries, windowDays);
  const allowed = new Set(dailySeries.map((d) => d.date));
  const windowCanonical = windowDays
    ? aggregateCanonicalSales(
        (rows || []).filter((row) => {
          const date = String(row.business_date || "").slice(0, 10);
          return windowStart && windowEnd ? date >= windowStart && date <= windowEnd : allowed.has(date);
        }),
      )
    : canonical;
  if (windowCanonical.status !== "live") return {...aggregateCommerceOrders([]),reason:windowCanonical.reason,openOrders:windowCanonical.openOrders,openCovers:windowCanonical.openCovers};

  const wow = compareWindowTotals(fullSeries, 7, 7, windowEnd);
  const norm = fourWeekNorm(fullSeries, windowEnd);
  const netSalesPct = wow.deltaPct;
  const coversPct =
    wow.prior && wow.prior.covers
      ? computeDeltaPct(wow.current.covers, wow.prior.covers)
      : null;
  const avgCheckPct =
    wow.current && wow.prior && wow.prior.orders
      ? computeDeltaPct(
          wow.current.orders ? wow.current.exVatNetSales / wow.current.orders : null,
          wow.prior.exVatNetSales / wow.prior.orders,
        )
      : null;

  return {
    status: "live",
    reason: null,
    netSales: windowCanonical.exVatNetSales,
    grossSales: windowCanonical.grossSales,
    vatAmount: windowCanonical.vatAmount,
    covers: windowCanonical.covers,
    orderCount: windowCanonical.completedOrders,
    avgCheck: windowCanonical.avgGuest,
    avgTicket: windowCanonical.avgTicket,
    discountTotal: windowCanonical.discountVatInc,
    discountExVat: windowCanonical.discountExVat,
    taxTotal: windowCanonical.vatAmount,
    dailySeries,
    weekdayBreakdown: windowCanonical.weekdayBreakdown,
    orderTypeBreakdown: windowCanonical.orderTypeBreakdown,
    earliestDate: dailySeries[0]?.date || windowCanonical.earliestDate,
    latestDate: dailySeries[dailySeries.length - 1]?.date || windowCanonical.latestDate,
    deltas: {
      netSalesPct,
      coversPct,
      avgCheckPct,
    },
    wow,
    fourWeekNorm: norm,
    openOrders: windowCanonical.openOrders,
    openCovers: windowCanonical.openCovers,
    openGrossSales: windowCanonical.openGrossSales,
    zeroValueCompletedOrders: windowCanonical.zeroValueCompletedOrders,
    zeroValueCompleted: windowCanonical.zeroValueCompleted,
    rowCount: windowCanonical.rowCount,
    basis: SALES_BASIS,
  };
}

function aggregateMenuEngineering(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      topItems: [],
      bottomItems: [],
      latestDate: null,
      rowCount: 0,
    };
  }

  const byItem = new Map();
  let latestDate = null;

  for (const row of rows) {
    const label = String(row.normalized_entity_label || "").trim();
    if (!label) continue;
    const d = String(row.business_date || "").slice(0, 10);
    if (d && (!latestDate || d > latestDate)) latestDate = d;
    const m = row.metrics || {};
    const sales = toFiniteNumber(m.sales) ?? 0;
    const qty = toFiniteNumber(m.quantity) ?? 0;
    const profit = toFiniteNumber(m.total_profit);
    const classification = typeof m.class === "string" ? m.class : null;

    const existing = byItem.get(label) || {
      label,
      sales: 0,
      quantity: 0,
      totalProfit: 0,
      hasProfit: false,
      classification: classification,
      days: 0,
    };
    existing.sales += sales;
    existing.quantity += qty;
    if (profit !== null) {
      existing.totalProfit += profit;
      existing.hasProfit = true;
    }
    if (classification) existing.classification = classification;
    existing.days += 1;
    byItem.set(label, existing);
  }

  const items = Array.from(byItem.values()).map((item) => ({
    label: item.label,
    sales: Math.round(item.sales * 100) / 100,
    quantity: Math.round(item.quantity),
    totalProfit: item.hasProfit ? Math.round(item.totalProfit * 100) / 100 : null,
    classification: item.classification || "Unclassified",
    days: item.days,
  }));

  const sortedBySales = [...items].sort((a, b) => b.sales - a.sales);
  const topItems = sortedBySales.slice(0, 8);
  const bottomItems = [...items]
    .filter((i) => i.quantity > 0)
    .sort((a, b) => a.sales - b.sales)
    .slice(0, 6);

  return {
    status: items.length > 0 ? "live" : "unavailable",
    topItems,
    bottomItems,
    latestDate,
    rowCount: rows.length,
  };
}

function aggregateCreatorSales(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      leaders: [],
      latestDate: null,
      rowCount: 0,
    };
  }

  const byCreator = new Map();
  let latestDate = null;

  for (const row of rows) {
    const label = String(row.normalized_entity_label || "").trim();
    if (!label) continue;
    const d = String(row.business_date || "").slice(0, 10);
    if (d && (!latestDate || d > latestDate)) latestDate = d;
    const m = row.metrics || {};
    const netSales = toFiniteNumber(m.net_sales) ?? 0;
    const guests = toFiniteNumber(m.guest_count) ?? 0;
    const orders = toFiniteNumber(m.order_count) ?? 0;
    const voids = toFiniteNumber(m.void_amount) ?? 0;

    const existing = byCreator.get(label) || {
      label,
      netSales: 0,
      guests: 0,
      orders: 0,
      voidAmount: 0,
      days: 0,
    };
    existing.netSales += netSales;
    existing.guests += guests;
    existing.orders += orders;
    existing.voidAmount += voids;
    existing.days += 1;
    byCreator.set(label, existing);
  }

  const leaders = Array.from(byCreator.values())
    .map((c) => ({
      ...c,
      netSales: Math.round(c.netSales * 100) / 100,
      guests: Math.round(c.guests),
      orders: Math.round(c.orders),
      voidAmount: Math.round(c.voidAmount * 100) / 100,
      avgCheck: c.orders > 0 ? Math.round((c.netSales / c.orders) * 100) / 100 : null,
      avgGuest: c.guests > 0 ? Math.round((c.netSales / c.guests) * 100) / 100 : null,
    }))
    .sort((a, b) => b.netSales - a.netSales)
    .slice(0, 8);

  return {
    status: leaders.length > 0 ? "live" : "unavailable",
    leaders,
    latestDate,
    rowCount: rows.length,
  };
}

function aggregateReconciliation(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      reason: "No commerce_reconciliation rows returned.",
      totalCashUp: null,
      totalFoodics: null,
      netDifference: null,
      avgAbsVariancePct: null,
      exceptionDays: 0,
      daysCount: 0,
      earliestDate: null,
      latestDate: null,
      rows: [],
    };
  }

  const sorted = [...rows].sort((a, b) =>
    String(b.business_date || "").localeCompare(String(a.business_date || "")),
  );

  let totalCashUp = 0;
  let totalFoodics = 0;
  let absPctSum = 0;
  let pctCount = 0;
  let exceptionDays = 0;

  for (const r of sorted) {
    const cash = toFiniteNumber(r.cash_up_sales) ?? 0;
    const foodics = toFiniteNumber(r.foodics_sales) ?? 0;
    const pct = toFiniteNumber(r.percentage_difference);
    totalCashUp += cash;
    totalFoodics += foodics;
    if (pct !== null) {
      const absPct = Math.abs(pct);
      absPctSum += absPct;
      pctCount += 1;
      if (absPct >= 1.0) exceptionDays += 1;
    }
  }

  const latestDate = String(sorted[0]?.business_date || "").slice(0, 10) || null;
  const earliestDate = String(sorted[sorted.length - 1]?.business_date || "").slice(0, 10) || null;

  return {
    status: "lagged",
    reason: latestDate ? "Drive Cash-Up sync currently covers through " + latestDate : null,
    totalCashUp: Math.round(totalCashUp * 100) / 100,
    totalFoodics: Math.round(totalFoodics * 100) / 100,
    netDifference: Math.round((totalCashUp - totalFoodics) * 100) / 100,
    avgAbsVariancePct: pctCount > 0 ? Math.round((absPctSum / pctCount) * 1000) / 1000 : null,
    exceptionDays,
    daysCount: sorted.length,
    earliestDate,
    latestDate,
    rows: sorted.slice(0, 30).map((r) => ({
      businessDate: String(r.business_date || "").slice(0, 10),
      cashUpSales: toFiniteNumber(r.cash_up_sales),
      foodicsSales: toFiniteNumber(r.foodics_sales),
      absoluteDifference: toFiniteNumber(r.absolute_difference),
      percentageDifference: toFiniteNumber(r.percentage_difference),
      historicalFoodicsSales: toFiniteNumber(r.historical_foodics_sales ?? r.stored_foodics_sales),
      historicalAbsoluteDifference: toFiniteNumber(r.historical_absolute_difference),
      postDiscountExVat: toFiniteNumber(r.post_discount_ex_vat),
      comparisonBasis: r.comparison_basis || "stored_foodics_sales",
      auditNote: r.audit_note || null,
    })),
  };
}

function aggregateMenuRollup(biPayload) {
  if (!biPayload || typeof biPayload !== "object") {
    return {
      status: "unavailable",
      qrScans: null,
      itemOpens: null,
      addonClicks: null,
      itemImpressions: null,
      dailySeries: [],
      latestDate: null,
    };
  }
  const funnel = biPayload.funnel || {};
  const qrScans = toFiniteNumber(funnel.qr_scans);
  const itemOpens = toFiniteNumber(funnel.item_opens);
  const addonClicks = toFiniteNumber(funnel.addon_clicks);
  const itemImpressions = toFiniteNumber(funnel.item_impressions);
  const rawSeries = Array.isArray(biPayload.by_hour) ? biPayload.by_hour : [];
  const dailySeries = rawSeries
    .filter((r) => r && (r.business_day_key || r.hour))
    .map((r) => ({
      date: String(r.business_day_key || r.hour).slice(0, 10),
      events: toFiniteNumber(r.count) ?? 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const latestDate = dailySeries.length > 0 ? dailySeries[dailySeries.length - 1].date : null;
  const hasData = qrScans !== null || dailySeries.length > 0;

  return {
    status: hasData ? "live" : "unavailable",
    qrScans,
    itemOpens,
    addonClicks,
    itemImpressions,
    dailySeries,
    latestDate,
  };
}

function aggregateReviewTracking(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      totalReviews: null,
      latestDate: null,
      staffCount: 0,
      rowCount: 0,
    };
  }
  let totalReviews = 0;
  let latestDate = null;
  const staff = new Set();
  for (const r of rows) {
    totalReviews += toFiniteNumber(r.review_count) ?? 0;
    const d = String(r.review_date || "").slice(0, 10);
    if (d && (!latestDate || d > latestDate)) latestDate = d;
    if (r.staff_name) staff.add(String(r.staff_name).trim());
  }
  return {
    status: "lagged",
    totalReviews: Math.round(totalReviews),
    latestDate,
    staffCount: staff.size,
    rowCount: rows.length,
  };
}

function buildActionableInsights({ orders, menuEngineering, creatorSales, reconciliation, menuRollup, sessionMix }) {
  const insights = [];

  if (orders.status === "live" && orders.dailySeries.length >= 2) {
    const peakDay = [...orders.dailySeries].sort((a, b) => b.netSales - a.netSales)[0];
    const deltaText =
      orders.deltas.netSalesPct !== null
        ? " (" + formatPercentMetric(orders.deltas.netSalesPct, { decimals: 1, signed: true }) + " vs. prior week)"
        : "";
    insights.push({
      id: "sales-momentum",
      severity: orders.deltas.netSalesPct !== null && orders.deltas.netSalesPct < -8 ? "attention" : "positive",
      category: "Commercial",
      title: "Peak trading day hit " + formatSarMetric(peakDay.netSales) + " on " + peakDay.date,
      detail:
        "Window net sales reached " +
        formatSarMetric(orders.netSales) +
        " across " +
        formatCountMetric(orders.covers) +
        " covers" +
        deltaText +
        ".",
      evidenceSource: "commerce_orders",
      evidenceTab: "orders",
    });
  }

  if (reconciliation.status === "lagged" && reconciliation.avgAbsVariancePct !== null) {
    insights.push({
      id: "cashup-reconciliation",
      severity: reconciliation.exceptionDays > 5 ? "attention" : "neutral",
      category: "Finance & Control",
      title:
        "Cash-Up vs. Foodics variance averages " +
        formatPercentMetric(reconciliation.avgAbsVariancePct, { decimals: 2 }),
      detail:
        reconciliation.daysCount +
        " reconciled days (" +
        (reconciliation.earliestDate || "—") +
        " to " +
        (reconciliation.latestDate || "—") +
        "); " +
        reconciliation.exceptionDays +
        " days exceeded 1.0% variance. Drive Cash-Up sync lags behind live POS.",
      evidenceSource: "commerce_reconciliation",
      evidenceTab: "reconciliation",
    });
  }

  if (menuEngineering.status === "live" && menuEngineering.topItems.length > 0) {
    const top = menuEngineering.topItems[0];
    insights.push({
      id: "menu-leader",
      severity: "positive",
      category: "Menu Engineering",
      title:
        "Top revenue item: " +
        top.label +
        " (" +
        formatSarMetric(top.sales) +
        ", " +
        formatCountMetric(top.quantity) +
        " sold)",
      detail:
        "Classification: " +
        top.classification +
        ". Live Foodics menu engineering feed verified through " +
        (menuEngineering.latestDate || "latest sync") +
        ".",
      evidenceSource: "foodics_normalized_observations",
      evidenceTab: "menu",
    });
  }

  if (creatorSales.status === "live" && creatorSales.leaders.length > 0) {
    const leader = creatorSales.leaders[0];
    insights.push({
      id: "creator-leader",
      severity: "positive",
      category: "Floor Performance",
      title:
        "Top sales creator: " +
        leader.label +
        " (" +
        formatSarMetric(leader.netSales) +
        ")",
      detail:
        formatCountMetric(leader.orders) +
        " orders and " +
        formatCountMetric(leader.guests) +
        " guests" +
        (leader.avgCheck !== null ? " at " + formatSarMetric(leader.avgCheck, { decimals: 1 }) + " avg check." : "."),
      evidenceSource: "foodics_normalized_observations",
      evidenceTab: "staff",
    });
  }

  if (sessionMix && sessionMix.byArchetype) {
    const fullService = sessionMix.byArchetype.full_service;
    const totalMixSales = Object.values(sessionMix.byArchetype).reduce(
      (s, a) => s + (toFiniteNumber(a?.netSales) ?? 0),
      0,
    );
    if (fullService && totalMixSales > 0) {
      const share = (fullService.netSales / totalMixSales) * 100;
      insights.push({
        id: "session-mix",
        severity: "neutral",
        category: "Guest Mix",
        title: "Full-service dining drives " + formatPercentMetric(share, { decimals: 1 }) + " of snapshot net sales",
        detail:
          "Published commerce session mix (" +
          (sessionMix.periodStart || "—") +
          " to " +
          (sessionMix.periodEnd || "—") +
          ") shows " +
          formatCountMetric(fullService.covers) +
          " full-service covers.",
        evidenceSource: "commerce_published_snapshots",
        evidenceTab: "freshness",
      });
    }
  }

  if (menuRollup.status === "live" && menuRollup.qrScans !== null) {
    insights.push({
      id: "qr-menu-engagement",
      severity: "neutral",
      category: "Digital Menu",
      title: formatCountMetric(menuRollup.qrScans) + " QR menu scans recorded via daily rollup",
      detail:
        formatCountMetric(menuRollup.itemOpens) +
        " item opens and " +
        formatCountMetric(menuRollup.addonClicks) +
        " add-on clicks (served via fast rollup RPC without scanning raw menu_events).",
      evidenceSource: "get_bi_dashboard_from_rollup",
      evidenceTab: "freshness",
    });
  }

  return insights;
}

function buildDataAvailabilityMatrix({
  orders,
  menuEngineering,
  creatorSales,
  reconciliation,
  menuRollup,
  reviewTracking,
  freshnessRows,
  syncStateRows,
  googleSnapshots,
  driveSync,
  inventoryMovementsThrough,
}) {
  const orderFreshness = (freshnessRows || []).find((r) => r.dataset === "orders");
  const menuSync = (syncStateRows || []).find((r) => r.report_type === "menu_engineering");
  const creatorSync = (syncStateRows || []).find((r) => r.report_type === "sales_by_creator");

  return [
    {
      id: "commerce_orders",
      domain: "POS Sales & Covers",
      source: "commerce_orders",
      status: orders.status === "live" ? "live" : "unavailable",
      freshThrough: orderFreshness?.data_through || orders.latestDate || UNAVAILABLE_LABEL,
      coverage: orders.orderCount != null ? orders.orderCount + " completed orders in window" : UNAVAILABLE_LABEL,
      note: "Completed orders only. Primary revenue is Ex-VAT Net (net_sales / 1.15). Open orders stay in the operational alert.",
      dataState: classifyDataState({
        value: orders.netSales,
        available: orders.status === "live",
        lastUpdated: orders.latestDate,
      }).state,
    },
    {
      id: "foodics_menu_engineering",
      domain: "Menu Engineering",
      source: "foodics_normalized_observations",
      status: menuEngineering.status === "live" ? "live" : "unavailable",
      freshThrough: menuSync?.last_success_date || menuEngineering.latestDate || UNAVAILABLE_LABEL,
      coverage: menuEngineering.rowCount ? menuEngineering.rowCount + " observations in window" : UNAVAILABLE_LABEL,
      note: "Live daily Foodics menu engineering (supersedes legacy foodics_sales_items).",
    },
    {
      id: "foodics_sales_by_creator",
      domain: "Staff Creator Sales",
      source: "foodics_normalized_observations",
      status: creatorSales.status === "live" ? "live" : "unavailable",
      freshThrough: creatorSync?.last_success_date || creatorSales.latestDate || UNAVAILABLE_LABEL,
      coverage: creatorSales.rowCount ? creatorSales.rowCount + " creator-days in window" : UNAVAILABLE_LABEL,
      note: "Live waiter / order creator sales performance.",
    },
    {
      id: "menu_events_rollup",
      domain: "Guest Menu & QR Rollup",
      source: "RPC get_bi_dashboard_from_rollup",
      status: menuRollup.status === "live" ? "live" : "unavailable",
      freshThrough: menuRollup.latestDate || UNAVAILABLE_LABEL,
      coverage: menuRollup.qrScans !== null ? formatCountMetric(menuRollup.qrScans) + " QR scans" : UNAVAILABLE_LABEL,
      note: "Served via SECURITY DEFINER rollup RPC (avoids 8.18 GB raw menu_events).",
    },
    {
      id: "commerce_reconciliation",
      domain: "Cash-Up vs. Foodics",
      source: "commerce_reconciliation",
      status: reconciliation.latestDate ? "stale" : "unavailable",
      freshThrough: reconciliation.latestDate || UNAVAILABLE_LABEL,
      coverage: reconciliation.daysCount ? reconciliation.daysCount + " reconciled days" : UNAVAILABLE_LABEL,
      note: reconciliation.latestDate
        ? "Stale · last reconciled " + reconciliation.latestDate + ". Drive Cash-Up sync is awaiting reconnect."
        : "Drive Cash-Up workbook sync stopped; awaiting approved sync refresh.",
      dataState: reconciliation.latestDate ? "stale" : "unavailable",
    },
    {
      id: "google_review_tracking",
      domain: "Reception Review Tracking",
      source: "google_review_tracking_entries",
      status: reviewTracking.status === "lagged" ? "lagged" : "unavailable",
      freshThrough: reviewTracking.latestDate || UNAVAILABLE_LABEL,
      coverage: reviewTracking.totalReviews !== null ? formatCountMetric(reviewTracking.totalReviews) + " tracked reviews" : UNAVAILABLE_LABEL,
      note: "Drive review tracking sheet synced through Nov 12, 2026.",
    },
    {
      id: "supernova_review_scans",
      domain: "QR Review Redirect Scans",
      source: "supernova_review_scans",
      status: "unavailable",
      freshThrough: UNAVAILABLE_LABEL,
      coverage: "Service-role only",
      note: "Unavailable in browser (service-role table; requires dedicated read-only server proxy).",
    },
    {
      id: "google_places_live",
      domain: "Google Places Live Rating",
      source: "/.netlify/functions/google-places",
      status: "unavailable",
      freshThrough: UNAVAILABLE_LABEL,
      coverage: "Server key pending",
      note: "Proxied server-side; returns Unavailable until GOOGLE_PLACES_API_KEY is configured.",
    },
    {
      id: "finance_pnl_payroll_cogs",
      domain: "Actual COGS, Payroll & P&L",
      source: "Pending Astra definitions & live feed",
      status: "unavailable",
      freshThrough: UNAVAILABLE_LABEL,
      coverage: "VERIFY test rows excluded",
      note: "Inventory invoice/movement VERIFY rows filtered out; no live P&L/payroll feed connected yet.",
    },
    {
      id: "google_review_snapshots",
      domain: "Google Review Snapshots",
      source: "google_review_snapshots",
      status: googleSnapshots?.latestDate ? "live" : "unavailable",
      freshThrough: googleSnapshots?.latestDate || UNAVAILABLE_LABEL,
      coverage: googleSnapshots?.rowCount ? googleSnapshots.rowCount + " snapshots" : UNAVAILABLE_LABEL,
      note: "Published Google rating snapshots. Missing snapshots stay Unavailable.",
    },
    {
      id: "drive_sync",
      domain: "Drive Sync",
      source: "ask_nac_drive_connections",
      status: driveSync?.reconnectRequired ? "stale" : driveSync?.connected ? "live" : "unavailable",
      freshThrough: driveSync?.label || UNAVAILABLE_LABEL,
      coverage: driveSync?.label || UNAVAILABLE_LABEL,
      note: driveSync?.reconnectRequired
        ? "Drive Sync: Reconnect Required"
        : driveSync?.connected
          ? "Drive connection is active."
          : "Drive sync status is Unavailable until the vault status endpoint responds.",
    },
    {
      id: "inventory_movements",
      domain: "Live Inventory Movements",
      source: "inventory_movements",
      status: "stale",
      freshThrough: inventoryMovementsThrough || "2026-09-30",
      coverage: "Live stock inactive",
      note: "Stale · last movement " + (inventoryMovementsThrough || "2026-09-30") + ". Live inventory is inactive; VERIFY rows are excluded.",
    },
  ];
}

/**
 * Fetches a unified, read-only commercial snapshot for Overview, Intelligence & Print Center.
 */
export async function fetchLiveCommercialSnapshot(options = {}) {
  const branchId = options.branchId || "khobar";
  const days = options.days || 30;
  const supabaseClient = options.supabaseClient === undefined ? supabase : options.supabaseClient;
  if (!supabaseClient || supabaseClient !== supabase) {
    return fetchLiveCommercialSnapshotUncached({ ...options, branchId, days, supabaseClient });
  }
  const identity=dashboardSessionIdentity(await readDashboardSession(supabaseClient));
  if(!identity||(options.accountIdentity&&identity!==options.accountIdentity)){
    throw new DashboardAccountScopeError("Commercial account changed or is unavailable; sign in and retry.");
  }
  // A direct service caller may not have a resolved profile. Its cache is
  // still session-qualified but cannot reuse a permission-scoped hook entry.
  const accountScope=options.accountIdentity===identity&&options.accountScope
    ? options.accountScope : JSON.stringify([identity,"direct"]);
  const result=await cachedDashboardQuery(
    commercialCacheKey(branchId,days,options.endDate,accountScope),
    async()=>{
      const snapshot=await fetchLiveCommercialSnapshotUncached({
        ...options,branchId,days,supabaseClient,accountScope,
        onPartialSnapshot:typeof options.onPartialSnapshot==="function"?partial=>{
          assertDashboardSession(supabaseClient,identity).then(()=>options.onPartialSnapshot(partial)).catch(()=>{});
        }:undefined,
      });
      await assertDashboardSession(supabaseClient,identity);
      return snapshot;
    },
    {bypass:Boolean(options.bypassCache),shouldCache:value=>!value?.errors?.length},
  );
  // Also verify callers waiting on an in-flight or warm result.
  await assertDashboardSession(supabaseClient,identity);
  return result;
}

async function fetchLiveCommercialSnapshotUncached({
  branchId = "khobar",
  days = 30,
  endDate = null,
  onPartialSnapshot,
  accountScope = null,
  supabaseClient = supabase,
} = {}) {
  const branch = normalizeBranch(branchId);
  const windowDays = Math.max(1, Math.min(90, Number(days) || 30));
  const fetchDays = Math.max(windowDays, 28);

  if (!supabaseClient || !branch) {
    return {
      branchId: branch || branchId,
      requestedEndDate: endDate,
      windowDays,
      fetchedAt: new Date().toISOString(),
      configured: false,
      orders: aggregateCommerceOrders([]),
      menuEngineering: aggregateMenuEngineering([]),
      creatorSales: aggregateCreatorSales([]),
      reconciliation: aggregateReconciliation([]),
      menuRollup: aggregateMenuRollup(null),
      reviewTracking: aggregateReviewTracking([]),
      sessionMix: null,
      insights: [],
      availabilityMatrix: buildDataAvailabilityMatrix({
        orders: aggregateCommerceOrders([]),
        menuEngineering: aggregateMenuEngineering([]),
        creatorSales: aggregateCreatorSales([]),
        reconciliation: aggregateReconciliation([]),
        menuRollup: aggregateMenuRollup(null),
        reviewTracking: aggregateReviewTracking([]),
        freshnessRows: [],
        syncStateRows: [],
      }),
      errors: [branch ? "Supabase client not configured." : "Select a specific permitted branch. Network commercial sales are not a single-branch total."],
    };
  }

  const driveSyncPromise = (async () => {
    let driveSync = { connected: false, reconnectRequired: false, label: UNAVAILABLE_LABEL };
    try {
      if (typeof supabaseClient.auth?.getSession === "function") {
        const sessionRes = await supabaseClient.auth.getSession();
        const session = sessionRes?.data?.session || null;
        if (session) {
          const status = await Promise.race([
            fetchDriveSyncStatus(supabaseClient, session),
            new Promise((resolve) => {
              setTimeout(() => resolve({ connected: false, error: "Drive status timed out" }), 2500);
            }),
          ]);
          const connectionStatus = String(status?.connection?.status || status?.status || "");
          const reconnectRequired =
            connectionStatus === "reconnect_required" ||
            Boolean(status?.connection?.reconnect_required) ||
            /invalid_grant|revoked/i.test(String(status?.connection?.last_error || status?.error || ""));
          driveSync = {
            connected: Boolean(status?.connected) && !reconnectRequired,
            reconnectRequired,
            label: reconnectRequired
              ? "Drive Sync: Reconnect Required"
              : status?.connected
                ? "Drive Sync: Connected"
                : UNAVAILABLE_LABEL,
            connection: status?.connection || null,
            latestRun: status?.latestRun || status?.latest_run || null,
          };
        }
      }
    } catch {
      driveSync = { connected: false, reconnectRequired: false, label: UNAVAILABLE_LABEL };
    }
    return driveSync;
  })();

  const readOrders = (anchor) => safeQuery("commerce_orders", () =>
    fetchAllPagedRows(() => {
      let q = supabaseClient.from("commerce_orders")
        .select("source_order_id,business_date,covers,subtotal,discount,tax,net_sales,status,order_type")
        .eq("branch_id",branch).gte("business_date",isoDateDaysAgo(anchor,fetchDays));
      if(endDate)q=q.lte("business_date",anchor);
      return q.order("business_date",{ascending:true}).order("source_order_id",{ascending:true});
    }));
  const summarizeOrders = (result, anchor) => {
    const start=isoDateDaysAgo(anchor,windowDays-1);
    const requested=calendarDatesBetween(start,anchor);
    const rows=result.ok?(result.data||[]).filter(row=>row.business_date<=anchor):[];
    const orders=aggregateCommerceOrders(rows,{windowDays,windowStart:start,windowEnd:anchor});
    const actual=new Set(orders.dailySeries.map(row=>row.date));
    const coveredDates=requested.filter(date=>actual.has(date));
    orders.windowCoverage={expected:requested.length,available:coveredDates.length,complete:requested.length>0&&coveredDates.length===requested.length,coveredDates};
    return orders;
  };
  // Explicit user-selected date does not require a freshness round trip.
  const fixedOrderRead=endDate?readOrders(endDate):null;
  if(fixedOrderRead && typeof onPartialSnapshot==="function"){
    fixedOrderRead.then(result=>{
      if(!result.ok)return;
      const orders=summarizeOrders(result,endDate);
      if(orders.netSales==null)return;
      onPartialSnapshot({branchId:branch,windowDays,requestedEndDate:endDate,anchorDate:endDate,windowStart:isoDateDaysAgo(endDate,windowDays-1),orders,pendingSources:true,configured:true,fetchedAt:new Date().toISOString()});
    }).catch(()=>{});
  }

  // First check freshness & sync state so our date window anchors to actual latest POS data
  const [freshnessRes, syncStateRes] = await Promise.all([
    safeQuery("commerce_dataset_freshness", () =>
      supabaseClient
        .from("commerce_dataset_freshness")
        .select("dataset,branch_id,data_through,last_success_at,status,quality")
        .eq("branch_id", branch),
    ),
    safeQuery("foodics_sync_state", () =>
      supabaseClient
        .from("foodics_sync_state")
        .select("report_type,branch_id,last_success_date,updated_at")
        .eq("branch_id", branch),
    ),
  ]);

  const freshnessRows = Array.isArray(freshnessRes.data) ? freshnessRes.data : [];
  const syncStateRows = Array.isArray(syncStateRes.data) ? syncStateRes.data : [];
  const orderAnchor = endDate ||
    freshnessRows.find((r) => r.dataset === "orders")?.data_through ||
    syncStateRows.find((r) => r.report_type === "orders")?.last_success_date ||
    new Date().toISOString().slice(0, 10);
  const sinceDate = isoDateDaysAgo(orderAnchor, fetchDays);
  const windowStart = isoDateDaysAgo(orderAnchor, windowDays - 1);
  const requestedDates = calendarDatesBetween(windowStart,orderAnchor);

  const [
    ordersRes,
    snapshotsRes,
    menuObsRes,
    creatorObsRes,
    reconciliationRes,
    rollupRes,
    reviewTrackingRes,
    googleSnapshotsRes,
    driveSync,
  ] = await Promise.all([
    fixedOrderRead || readOrders(orderAnchor),
    safeQuery("commerce_published_snapshots", () => {
      let q=supabaseClient.from("commerce_published_snapshots").select("period_start,period_end,capability_set,status,mix,published_at").eq("branch_id",branch).eq("status","published");
      if(endDate)q=q.lte("period_end",orderAnchor);
      return q.order("period_end",{ascending:false}).limit(1);
    }),
    safeQuery("foodics_normalized_observations:menu_engineering", () =>
      fetchAllPagedRows(() => supabaseClient
        .from("foodics_normalized_observations")
        .select("business_date,normalized_entity_label,metrics")
        .eq("branch_id", branch)
        .eq("report_type", "menu_engineering")
        .eq("is_current", true)
        .gte("business_date", sinceDate)
        .order("business_date", { ascending: false })
        .order("business_key", { ascending: true })),
    ),
    safeQuery("foodics_normalized_observations:sales_by_creator", () =>
      fetchAllPagedRows(() => supabaseClient
        .from("foodics_normalized_observations")
        .select("business_date,normalized_entity_label,metrics")
        .eq("branch_id", branch)
        .eq("report_type", "sales_by_creator")
        .eq("is_current", true)
        .gte("business_date", sinceDate)
        .order("business_date", { ascending: false })
        .order("business_key", { ascending: true })),
    ),
    safeQuery("commerce_reconciliation", () => {
      let q=supabaseClient.from("commerce_reconciliation").select("business_date,cash_up_sales,foodics_sales,absolute_difference,percentage_difference").eq("branch_id",branch);
      if(endDate)q=q.lte("business_date",orderAnchor);
      return q.order("business_date",{ascending:false}).limit(180);
    }),
    endDate
      ? safeQuery("get_admin_menu_calendar_rollup", () =>
          readCalendarMenuReport(supabaseClient,{branchId:branch,start:windowStart,end:orderAnchor,legacyHours:orderAnchor===commercialBusinessDate()?windowDays*24:null}))
      : safeQuery("get_bi_dashboard_from_rollup", () =>
          cachedRpcQuery(supabaseClient, "get_bi_dashboard_from_rollup", { p_branch: branch, p_hours: windowDays * 24 }, { accountScope }),
        ),
    safeQuery("google_review_tracking_entries", () => {
      if(endDate) return fetchAllPagedRows(() => supabaseClient.from("google_review_tracking_entries")
        .select("id,review_date,staff_name,review_count").eq("branch_id",branch)
        .gte("review_date",windowStart).lte("review_date",orderAnchor).order("review_date",{ascending:false}).order("id"));
      return supabaseClient.from("google_review_tracking_entries").select("review_date,staff_name,review_count").eq("branch_id",branch).order("review_date",{ascending:false}).limit(500);
    }),
    safeQuery("google_review_snapshots", () => {
      let q=supabaseClient.from("google_review_snapshots").select("snapshot_date,branch_id,rating,review_count").eq("branch_id",branch);
      if(endDate)q=q.lte("snapshot_date",orderAnchor);
      return q.order("snapshot_date",{ascending:false}).limit(60);
    }),
    queryDeadline(() => driveSyncPromise, 3000).catch(() => ({ connected: false, reconnectRequired: false, label: UNAVAILABLE_LABEL })),
  ]);

  const withinWindow = (rows) => (rows || []).filter((row) => row.business_date >= windowStart && row.business_date <= orderAnchor);
  const throughAnchor = (rows) => (rows || []).filter((row) => row.business_date <= orderAnchor);
  const orders = summarizeOrders(ordersRes, orderAnchor);
  const menuEngineering = aggregateMenuEngineering(menuObsRes.ok ? withinWindow(menuObsRes.data) : []);
  const creatorSales = aggregateCreatorSales(creatorObsRes.ok ? withinWindow(creatorObsRes.data) : []);
  const reconciliation = aggregateReconciliation(
    enrichReconciliationRows(
      reconciliationRes.ok ? (endDate ? (reconciliationRes.data || []).filter(row=>row.business_date<=orderAnchor) : reconciliationRes.data) : [],
      ordersRes.ok ? throughAnchor(ordersRes.data) : [],
    ),
  );
  const scopedMenu=rollupRes.ok?rollupRes.data:null;
  const menuRollup = endDate
    ? scopedMenu?.legacy
      ? {...aggregateMenuRollup(scopedMenu.legacy),coverage:{expected:requestedDates.length,available:requestedDates.length,complete:true,label:requestedDates.length+"/"+requestedDates.length+" calendar dates with rollup evidence"},basis:"Exact-date legacy calendar rollup; approximate session slices."}
      : {...calendarMenuRollup(scopedMenu?.rows,branch,requestedDates),reason:scopedMenu?.reason || (rollupRes.ok?null:"Date-bound menu analytics could not be read.")}
    : aggregateMenuRollup(scopedMenu);
  const reviewRows = reviewTrackingRes.ok ? reviewTrackingRes.data || [] : [];
  const reviewTracking = aggregateReviewTracking(endDate ? reviewRows.filter(row=>row.review_date>=windowStart&&row.review_date<=orderAnchor) : reviewRows);
  const snapshotRows = googleSnapshotsRes.ok && Array.isArray(googleSnapshotsRes.data) ? googleSnapshotsRes.data.filter(row=>!endDate || row.snapshot_date<=orderAnchor) : [];
  const verifiedGoogle = snapshotRows.find(row=>row.branch_id===branch && toFiniteNumber(row.rating)!=null && Number(row.rating)>=1 && Number(row.rating)<=5);
  const googleCount=toFiniteNumber(verifiedGoogle?.review_count);
  const googleSnapshots = {
    rowCount: snapshotRows.length || null,
    latestDate: verifiedGoogle?.snapshot_date ? String(verifiedGoogle.snapshot_date).slice(0, 10) : null,
    rating: toFiniteNumber(verifiedGoogle?.rating),
    reviewCount: Number.isInteger(googleCount) && googleCount>=0 ? googleCount : null,
  };

  const latestSnapshot = snapshotsRes.ok && Array.isArray(snapshotsRes.data) ? snapshotsRes.data[0] : null;
  const sessionMix = latestSnapshot
    ? {
        periodStart: latestSnapshot.period_start,
        periodEnd: latestSnapshot.period_end,
        publishedAt: latestSnapshot.published_at,
        byArchetype: latestSnapshot.mix?.byArchetype || null,
      }
    : null;

  const insights = buildActionableInsights({
    orders,
    menuEngineering,
    creatorSales,
    reconciliation,
    menuRollup,
    sessionMix,
  });

  const availabilityMatrix = buildDataAvailabilityMatrix({
    orders,
    menuEngineering,
    creatorSales,
    reconciliation,
    menuRollup,
    reviewTracking,
    freshnessRows,
    syncStateRows,
    googleSnapshots,
    driveSync,
    inventoryMovementsThrough: null,
  });

  const alerts = [];
  if (orders.openOrders) {
    alerts.push({
      id: "open-orders",
      severity: "attention",
      label: orders.openOrders + " open unclosed orders",
      detail: "Open orders are excluded from Ex-VAT Net Sales, completed orders, and covers.",
    });
  }
  if (reconciliation.latestDate && orders.latestDate && reconciliation.latestDate < orders.latestDate) {
    alerts.push({
      id: "stale-recon",
      severity: "attention",
      label: "Reconciliation stale · " + reconciliation.latestDate,
      detail: "Cash-Up vs Foodics is last reconciled on " + reconciliation.latestDate + ".",
    });
  }
  if (driveSync.reconnectRequired) {
    alerts.push({
      id: "drive-reconnect",
      severity: "attention",
      label: "Drive Sync: Reconnect Required",
      detail: "Google Drive authorization must be reconnected before Cash-Up sync can resume.",
    });
  }

  const errors = [
    freshnessRes,
    syncStateRes,
    ordersRes,
    snapshotsRes,
    menuObsRes,
    creatorObsRes,
    reconciliationRes,
    rollupRes,
    reviewTrackingRes,
    googleSnapshotsRes,
  ]
    .filter((r) => !r.ok)
    .map((r) => r.label + ": " + r.error);

  return {
    branchId: branch,
    windowDays,
    requestedEndDate: endDate,
    sinceDate,
    anchorDate: orderAnchor,
    windowStart,
    fetchedAt: new Date().toISOString(),
    configured: true,
    orders,
    menuEngineering,
    creatorSales,
    reconciliation,
    menuRollup,
    reviewTracking,
    googleSnapshots,
    driveSync,
    sessionMix,
    insights,
    alerts,
    availabilityMatrix,
    errors,
    salesBasis: SALES_BASIS,
  };
}

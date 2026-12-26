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
  anchor.setUTCDate(anchor.getUTCDate() - Math.max(1, daysBack));
  return anchor.toISOString().slice(0, 10);
}

function normalizeBranch(branchId) {
  const raw = String(branchId || "khobar").trim().toLowerCase();
  if (!raw || raw === "all" || raw === "network") return "khobar";
  return raw;
}

async function safeQuery(label, runner) {
  try {
    const res = await runner();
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

function aggregateCommerceOrders(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      status: "unavailable",
      reason: "No live commerce_orders rows returned for the selected window.",
      netSales: null,
      covers: null,
      orderCount: null,
      avgCheck: null,
      discountTotal: null,
      taxTotal: null,
      dailySeries: [],
      latestDate: null,
      earliestDate: null,
      deltas: { netSalesPct: null, coversPct: null, avgCheckPct: null },
      rowCount: 0,
    };
  }

  const byDate = new Map();
  let netSales = 0;
  let covers = 0;
  let discountTotal = 0;
  let taxTotal = 0;
  let orderCount = 0;

  for (const row of rows) {
    const status = String(row.status || "").toLowerCase();
    if (status === "voided" || status === "cancelled" || status === "canceled") continue;
    const dateKey = String(row.business_date || "").slice(0, 10);
    if (!dateKey) continue;

    const ns = toFiniteNumber(row.net_sales) ?? 0;
    const cv = toFiniteNumber(row.covers) ?? 0;
    const dc = toFiniteNumber(row.discount) ?? 0;
    const tx = toFiniteNumber(row.tax) ?? 0;

    netSales += ns;
    covers += cv;
    discountTotal += dc;
    taxTotal += tx;
    orderCount += 1;

    const entry = byDate.get(dateKey) || {
      date: dateKey,
      netSales: 0,
      covers: 0,
      orders: 0,
    };
    entry.netSales += ns;
    entry.covers += cv;
    entry.orders += 1;
    byDate.set(dateKey, entry);
  }

  const dailySeries = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      ...d,
      netSales: Math.round(d.netSales * 100) / 100,
      avgCheck: d.covers > 0 ? Math.round((d.netSales / d.covers) * 100) / 100 : null,
    }));

  if (orderCount === 0 || dailySeries.length === 0) {
    return {
      status: "unavailable",
      reason: "No completed orders in the selected window.",
      netSales: null,
      covers: null,
      orderCount: null,
      avgCheck: null,
      discountTotal: null,
      taxTotal: null,
      dailySeries: [],
      latestDate: null,
      earliestDate: null,
      deltas: { netSalesPct: null, coversPct: null, avgCheckPct: null },
      rowCount: 0,
    };
  }

  // Period-over-period delta: second half vs first half of available daily series
  const mid = Math.floor(dailySeries.length / 2);
  let netSalesPct = null;
  let coversPct = null;
  let avgCheckPct = null;
  if (mid >= 2) {
    const prev = dailySeries.slice(0, mid);
    const curr = dailySeries.slice(dailySeries.length - mid);
    const prevSales = prev.reduce((s, d) => s + d.netSales, 0);
    const currSales = curr.reduce((s, d) => s + d.netSales, 0);
    const prevCovers = prev.reduce((s, d) => s + d.covers, 0);
    const currCovers = curr.reduce((s, d) => s + d.covers, 0);
    const prevAvg = prevCovers > 0 ? prevSales / prevCovers : null;
    const currAvg = currCovers > 0 ? currSales / currCovers : null;
    netSalesPct = computeDeltaPct(currSales, prevSales);
    coversPct = computeDeltaPct(currCovers, prevCovers);
    avgCheckPct = computeDeltaPct(currAvg, prevAvg);
  }

  return {
    status: "live",
    reason: null,
    netSales: Math.round(netSales * 100) / 100,
    covers: Math.round(covers),
    orderCount,
    avgCheck: covers > 0 ? Math.round((netSales / covers) * 100) / 100 : null,
    discountTotal: Math.round(discountTotal * 100) / 100,
    taxTotal: Math.round(taxTotal * 100) / 100,
    dailySeries,
    earliestDate: dailySeries[0].date,
    latestDate: dailySeries[dailySeries.length - 1].date,
    deltas: {
      netSalesPct,
      coversPct,
      avgCheckPct,
    },
    rowCount: rows.length,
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
      avgCheck: c.guests > 0 ? Math.round((c.netSales / c.guests) * 100) / 100 : null,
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
        ? " (" + formatPercentMetric(orders.deltas.netSalesPct, { decimals: 1, signed: true }) + " vs. prior half-window)"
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
      coverage: orders.rowCount ? orders.rowCount + " orders in window" : UNAVAILABLE_LABEL,
      note: "Authenticated read-only branch-scoped Foodics POS orders.",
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
      status: reconciliation.status === "lagged" ? "lagged" : "unavailable",
      freshThrough: reconciliation.latestDate || UNAVAILABLE_LABEL,
      coverage: reconciliation.daysCount ? reconciliation.daysCount + " reconciled days" : UNAVAILABLE_LABEL,
      note: "Drive Cash-Up workbook sync stopped Nov 12, 2026; awaiting approved sync refresh.",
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
  ];
}

/**
 * Fetches a unified, read-only commercial snapshot for Overview, Intelligence & Print Center.
 */
export async function fetchLiveCommercialSnapshot({
  branchId = "khobar",
  days = 30,
  supabaseClient = supabase,
} = {}) {
  const branch = normalizeBranch(branchId);
  const windowDays = Math.max(7, Math.min(90, Number(days) || 30));

  if (!supabaseClient) {
    return {
      branchId: branch,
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
      errors: ["Supabase client not configured."],
    };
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
  const orderAnchor =
    freshnessRows.find((r) => r.dataset === "orders")?.data_through ||
    syncStateRows[0]?.last_success_date ||
    new Date().toISOString().slice(0, 10);
  const sinceDate = isoDateDaysAgo(orderAnchor, windowDays);

  const [
    ordersRes,
    snapshotsRes,
    menuObsRes,
    creatorObsRes,
    reconciliationRes,
    rollupRes,
    reviewTrackingRes,
  ] = await Promise.all([
    safeQuery("commerce_orders", () =>
      supabaseClient
        .from("commerce_orders")
        .select("business_date,covers,subtotal,discount,tax,net_sales,status,order_type")
        .eq("branch_id", branch)
        .gte("business_date", sinceDate)
        .order("business_date", { ascending: true })
        .limit(5000),
    ),
    safeQuery("commerce_published_snapshots", () =>
      supabaseClient
        .from("commerce_published_snapshots")
        .select("period_start,period_end,capability_set,status,mix,published_at")
        .eq("branch_id", branch)
        .eq("status", "published")
        .order("period_end", { ascending: false })
        .limit(1),
    ),
    safeQuery("foodics_normalized_observations:menu_engineering", () =>
      supabaseClient
        .from("foodics_normalized_observations")
        .select("business_date,normalized_entity_label,metrics")
        .eq("branch_id", branch)
        .eq("report_type", "menu_engineering")
        .eq("is_current", true)
        .gte("business_date", sinceDate)
        .order("business_date", { ascending: false })
        .limit(4000),
    ),
    safeQuery("foodics_normalized_observations:sales_by_creator", () =>
      supabaseClient
        .from("foodics_normalized_observations")
        .select("business_date,normalized_entity_label,metrics")
        .eq("branch_id", branch)
        .eq("report_type", "sales_by_creator")
        .eq("is_current", true)
        .gte("business_date", sinceDate)
        .order("business_date", { ascending: false })
        .limit(2000),
    ),
    safeQuery("commerce_reconciliation", () =>
      supabaseClient
        .from("commerce_reconciliation")
        .select("business_date,cash_up_sales,foodics_sales,absolute_difference,percentage_difference")
        .eq("branch_id", branch)
        .order("business_date", { ascending: false })
        .limit(180),
    ),
    safeQuery("get_bi_dashboard_from_rollup", () =>
      supabaseClient.rpc("get_bi_dashboard_from_rollup", {
        p_branch: branch,
        p_hours: windowDays * 24,
      }),
    ),
    safeQuery("google_review_tracking_entries", () =>
      supabaseClient
        .from("google_review_tracking_entries")
        .select("review_date,staff_name,review_count")
        .eq("branch_id", branch)
        .order("review_date", { ascending: false })
        .limit(500),
    ),
  ]);

  const orders = aggregateCommerceOrders(ordersRes.ok ? ordersRes.data : []);
  const menuEngineering = aggregateMenuEngineering(menuObsRes.ok ? menuObsRes.data : []);
  const creatorSales = aggregateCreatorSales(creatorObsRes.ok ? creatorObsRes.data : []);
  const reconciliation = aggregateReconciliation(reconciliationRes.ok ? reconciliationRes.data : []);
  const menuRollup = aggregateMenuRollup(rollupRes.ok ? rollupRes.data : null);
  const reviewTracking = aggregateReviewTracking(reviewTrackingRes.ok ? reviewTrackingRes.data : []);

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
  });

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
  ]
    .filter((r) => !r.ok)
    .map((r) => r.label + ": " + r.error);

  return {
    branchId: branch,
    windowDays,
    sinceDate,
    anchorDate: orderAnchor,
    fetchedAt: new Date().toISOString(),
    configured: true,
    orders,
    menuEngineering,
    creatorSales,
    reconciliation,
    menuRollup,
    reviewTracking,
    sessionMix,
    insights,
    availabilityMatrix,
    errors,
  };
}

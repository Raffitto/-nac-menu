/**
 * Read-only operational source coverage.
 * Queries existing browser-readable tables. Missing, failed, stale, partial,
 * and unreconciled states stay distinct. Never synthesizes 0 for absent feeds.
 */

import { supabase } from "../../lib/supabase";
import { UNAVAILABLE_LABEL, toFiniteNumber } from "./liveCommercialDataService";

export const COVERAGE_STATES = Object.freeze({
  FRESH: "fresh",
  STALE: "stale",
  PARTIAL: "partial",
  UNRECONCILED: "unreconciled",
  UNAVAILABLE: "unavailable",
});

const STALE_AFTER_DAYS = 3;

function isoDate(value) {
  if (!value) return null;
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function daysBetween(laterIso, earlierIso) {
  if (!laterIso || !earlierIso) return null;
  const later = new Date(laterIso + "T12:00:00Z").getTime();
  const earlier = new Date(earlierIso + "T12:00:00Z").getTime();
  if (!Number.isFinite(later) || !Number.isFinite(earlier)) return null;
  return Math.round((later - earlier) / 86400000);
}

export function classifyCoverage({
  available = true,
  failed = false,
  rowCount = null,
  latestDate = null,
  asOfDate = null,
  unreconciled = false,
  partial = false,
} = {}) {
  if (failed || available === false) {
    return { state: COVERAGE_STATES.UNAVAILABLE, label: "Unavailable / action needed" };
  }
  if (unreconciled) {
    return { state: COVERAGE_STATES.UNRECONCILED, label: "Unreconciled" };
  }
  if (partial) {
    return { state: COVERAGE_STATES.PARTIAL, label: "Partial" };
  }
  if (!latestDate && (rowCount === null || rowCount === 0)) {
    return { state: COVERAGE_STATES.UNAVAILABLE, label: "Unavailable / action needed" };
  }
  const age = daysBetween(asOfDate, latestDate);
  if (age !== null && age > STALE_AFTER_DAYS) {
    return { state: COVERAGE_STATES.STALE, label: "Stale" };
  }
  return { state: COVERAGE_STATES.FRESH, label: "Connected & fresh" };
}

async function safeQuery(label, run) {
  try {
    const result = await run();
    if (result?.error) {
      return { ok: false, label, data: null, error: result.error.message || String(result.error) };
    }
    return { ok: true, label, data: result?.data ?? null, error: null };
  } catch (err) {
    return { ok: false, label, data: null, error: err?.message || String(err) };
  }
}

function latestFrom(rows, field) {
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows
    .map((row) => isoDate(row?.[field]))
    .filter(Boolean)
    .sort()
    .at(-1) || null;
}

function sourceRow({
  id,
  domain,
  source,
  query,
  latestField,
  asOfDate,
  note,
  unreconciled = false,
  countLabel = "records",
}) {
  const rows = query.ok && Array.isArray(query.data) ? query.data : [];
  const latestDate = latestFrom(rows, latestField);
  const classified = classifyCoverage({
    available: query.ok,
    failed: !query.ok,
    rowCount: query.ok ? rows.length : null,
    latestDate,
    asOfDate,
    unreconciled,
  });
  return {
    id,
    domain,
    source,
    state: classified.state,
    label: classified.label,
    latestDate: latestDate || UNAVAILABLE_LABEL,
    coverage: query.ok
      ? (rows.length ? rows.length + " " + countLabel : "No rows returned")
      : UNAVAILABLE_LABEL,
    note: query.ok ? note : (query.error || note),
    rowCount: query.ok ? rows.length : null,
  };
}

function vaultSource({ id, domain, reportTypes, filesQuery, asOfDate, note }) {
  const rows = filesQuery.ok && Array.isArray(filesQuery.data)
    ? filesQuery.data.filter((row) => reportTypes.includes(String(row.report_type || "")))
    : [];
  const latestDate = latestFrom(rows, "period_end") || latestFrom(rows, "updated_at");
  const classified = classifyCoverage({
    available: filesQuery.ok,
    failed: !filesQuery.ok,
    rowCount: filesQuery.ok ? rows.length : null,
    latestDate,
    asOfDate,
  });
  return {
    id,
    domain,
    source: "ask_nac_files · " + reportTypes.join(", "),
    state: classified.state,
    label: classified.label,
    latestDate: latestDate || UNAVAILABLE_LABEL,
    coverage: filesQuery.ok
      ? (rows.length ? rows.length + " vault files" : "No ingested files")
      : UNAVAILABLE_LABEL,
    note: filesQuery.ok ? note : (filesQuery.error || note),
    rowCount: filesQuery.ok ? rows.length : null,
  };
}

export function summarizeCoverage(sources) {
  const list = Array.isArray(sources) ? sources : [];
  return {
    fresh: list.filter((row) => row.state === COVERAGE_STATES.FRESH).length,
    stale: list.filter((row) => row.state === COVERAGE_STATES.STALE).length,
    partial: list.filter((row) => row.state === COVERAGE_STATES.PARTIAL).length,
    unreconciled: list.filter((row) => row.state === COVERAGE_STATES.UNRECONCILED).length,
    unavailable: list.filter((row) => row.state === COVERAGE_STATES.UNAVAILABLE).length,
    total: list.length,
  };
}

export function wastageFromMovements(rows, { asOfDate } = {}) {
  if (!Array.isArray(rows)) {
    return { value: null, state: COVERAGE_STATES.UNAVAILABLE, latestDate: null };
  }
  const waste = rows.filter((row) => ["disposal", "waste"].includes(String(row.movement_type || "")));
  const latestDate = latestFrom(rows, "business_date");
  const classified = classifyCoverage({
    available: true,
    rowCount: rows.length,
    latestDate,
    asOfDate,
  });
  if (!rows.length) {
    return { value: null, state: COVERAGE_STATES.UNAVAILABLE, latestDate: null };
  }
  const total = waste.reduce((sum, row) => {
    const cost = toFiniteNumber(row.total_cost);
    return cost === null ? sum : sum + Math.abs(cost);
  }, 0);
  const anyCost = waste.some((row) => toFiniteNumber(row.total_cost) !== null);
  return {
    value: waste.length === 0 ? 0 : (anyCost ? total : null),
    state: classified.state,
    latestDate,
    rowCount: waste.length,
  };
}

export async function fetchOperationalCoverage({
  branchId = "khobar",
  asOfDate = new Date().toISOString().slice(0, 10),
  supabaseClient = supabase,
} = {}) {
  const branch = String(branchId || "khobar");
  if (!supabaseClient) {
    return {
      branchId: branch,
      asOfDate,
      sources: [],
      summary: summarizeCoverage([]),
      wastage: { value: null, state: COVERAGE_STATES.UNAVAILABLE },
      errors: ["Supabase client not configured."],
    };
  }

  const [
    freshness,
    orders,
    recon,
    reviews,
    reviewEvents,
    portalStaff,
    invoices,
    recipes,
    ingredients,
    movements,
    vaultFiles,
  ] = await Promise.all([
    safeQuery("commerce_dataset_freshness", () =>
      supabaseClient.from("commerce_dataset_freshness").select("dataset,branch_id,data_through,last_success_at,status").eq("branch_id", branch),
    ),
    safeQuery("commerce_orders", () =>
      supabaseClient.from("commerce_orders").select("business_date,status,net_sales").eq("branch_id", branch).order("business_date", { ascending: false }).limit(40),
    ),
    safeQuery("commerce_reconciliation", () =>
      supabaseClient.from("commerce_reconciliation").select("business_date,cash_up_sales,foodics_sales").eq("branch_id", branch).order("business_date", { ascending: false }).limit(40),
    ),
    safeQuery("google_review_snapshots", () =>
      supabaseClient.from("google_review_snapshots").select("snapshot_date,rating,review_count").eq("branch_id", branch).order("snapshot_date", { ascending: false }).limit(20),
    ),
    safeQuery("review_events", () =>
      supabaseClient.from("review_events").select("created_at,branch_id").eq("branch_id", branch).order("created_at", { ascending: false }).limit(40),
    ),
    safeQuery("review_portal_staff", () =>
      supabaseClient.from("review_portal_staff").select("branch_id,employee_name,url_slug").eq("branch_id", branch).limit(200),
    ),
    safeQuery("inventory_invoices", () =>
      supabaseClient.from("inventory_invoices").select("id,branch_id,invoice_number,invoice_date,notes,status").eq("branch_id", branch).order("invoice_date", { ascending: false }).limit(80),
    ),
    safeQuery("inventory_recipes", () =>
      supabaseClient.from("inventory_recipes").select("id,name,branch_id,active").eq("branch_id", branch).limit(400),
    ),
    safeQuery("inventory_ingredients", () =>
      supabaseClient.from("inventory_ingredients").select("id,canonical_name,branch_id,active").eq("branch_id", branch).limit(400),
    ),
    safeQuery("inventory_movements", () =>
      supabaseClient.from("inventory_movements").select("id,branch_id,movement_type,total_cost,business_date,notes").eq("branch_id", branch).order("business_date", { ascending: false }).limit(400),
    ),
    safeQuery("ask_nac_files", () =>
      supabaseClient.from("ask_nac_files").select("id,report_type,primary_branch_id,period_end,updated_at,status").eq("primary_branch_id", branch).limit(200),
    ),
  ]);

  const freshnessRows = freshness.ok && Array.isArray(freshness.data) ? freshness.data : [];
  const ordersThrough = freshnessRows.find((row) => row.dataset === "orders")?.data_through || latestFrom(orders.data, "business_date");

  const sources = [
    {
      id: "foodics_sales",
      domain: "Foodics sales, orders, covers",
      source: "commerce_orders · commerce_dataset_freshness",
      ...classifyCoverage({
        available: orders.ok || freshness.ok,
        failed: !orders.ok && !freshness.ok,
        rowCount: orders.ok && Array.isArray(orders.data) ? orders.data.length : null,
        latestDate: isoDate(ordersThrough),
        asOfDate,
      }),
      latestDate: isoDate(ordersThrough) || UNAVAILABLE_LABEL,
      coverage: orders.ok && Array.isArray(orders.data) ? orders.data.length + " recent orders" : UNAVAILABLE_LABEL,
      note: "Completed-order sales basis. Open orders stay excluded.",
    },
    sourceRow({
      id: "cash_up",
      domain: "Cash-Up and reconciliation",
      source: "commerce_reconciliation",
      query: recon,
      latestField: "business_date",
      asOfDate,
      note: "Cash-Up vs Foodics. Historical variance stays unreconciled until Drive sync resumes.",
      unreconciled: recon.ok && Array.isArray(recon.data) && recon.data.length > 0 && isoDate(latestFrom(recon.data, "business_date")) < "2026-12-01",
      countLabel: "reconciled days",
    }),
    sourceRow({
      id: "google_reviews",
      domain: "Google reviews",
      source: "google_review_snapshots",
      query: reviews,
      latestField: "snapshot_date",
      asOfDate,
      note: "Published rating snapshots.",
      countLabel: "snapshots",
    }),
    sourceRow({
      id: "staff_qr",
      domain: "Staff QR / review events",
      source: "review_events · review_portal_staff",
      query: reviewEvents.ok ? reviewEvents : portalStaff,
      latestField: reviewEvents.ok ? "created_at" : "url_slug",
      asOfDate,
      note: portalStaff.ok && Array.isArray(portalStaff.data)
        ? portalStaff.data.length + " review-portal staff mappings"
        : "Staff QR mappings unavailable.",
      countLabel: "events",
    }),
    vaultSource({
      id: "drive_workbooks",
      domain: "Google Drive operational workbooks",
      reportTypes: ["cash_up", "weekly_sales_overview", "daily_logbook"],
      filesQuery: vaultFiles,
      asOfDate,
      note: "Drive vault files already ingested. Reconnect Drive from Settings or Weekly Reports if sync is stale.",
    }),
    vaultSource({
      id: "daily_logbooks",
      domain: "Daily logbooks",
      reportTypes: ["daily_logbook"],
      filesQuery: vaultFiles,
      asOfDate,
      note: "Keyword-ingested logbooks. Missing files stay Unavailable.",
    }),
    vaultSource({
      id: "cash_expenses",
      domain: "Cash expenses",
      reportTypes: ["cash_expense", "petty_cash", "cash_up"],
      filesQuery: vaultFiles,
      asOfDate,
      note: "Expense evidence comes from ingested cash workbooks when present.",
    }),
    sourceRow({
      id: "wastage_transfers_staff_meals",
      domain: "Wastage, transfers, staff meals",
      source: "inventory_movements",
      query: movements,
      latestField: "business_date",
      asOfDate,
      note: "Live stock deductions remain inactive. VERIFY rows are not treated as commercial truth.",
      countLabel: "movements",
    }),
    sourceRow({
      id: "recipes_costing",
      domain: "Recipes and ingredient costing",
      source: "inventory_recipes · inventory_ingredients",
      query: recipes.ok ? recipes : ingredients,
      latestField: "name",
      asOfDate,
      note: "Unverified recipe cost stays blank. Missing cost is never shown as 0.",
      countLabel: "recipes",
    }),
    sourceRow({
      id: "supplier_invoices",
      domain: "Supplier invoices and purchasing",
      source: "inventory_invoices",
      query: invoices,
      latestField: "invoice_date",
      asOfDate,
      note: "Invoice intake remains review-only.",
      countLabel: "invoices",
    }),
    vaultSource({
      id: "historical_pnl",
      domain: "Historical P&L documents",
      reportTypes: ["pnl", "income_statement", "finance_pnl"],
      filesQuery: vaultFiles,
      asOfDate,
      note: "Official P&L structure stays Unavailable where finance inputs are not connected.",
    }),
    vaultSource({
      id: "staff_performance_rota",
      domain: "Staff performance and rota",
      reportTypes: ["staff_performance", "rota", "weekly_rota"],
      filesQuery: vaultFiles,
      asOfDate,
      note: "Creator sales remain on Foodics observations; rota files appear here when ingested.",
    }),
    {
      id: "sevenrooms",
      domain: "SevenRooms reservations and reception",
      source: "SevenRooms",
      state: COVERAGE_STATES.UNAVAILABLE,
      label: "Unavailable / action needed",
      latestDate: UNAVAILABLE_LABEL,
      coverage: UNAVAILABLE_LABEL,
      note: "No authorized SevenRooms API client is connected. Floor reference data is not live reservation performance.",
      rowCount: null,
    },
  ].map((row) => ({
    ...row,
    state: row.state,
    label: row.label,
  }));

  const errors = [
    freshness, orders, recon, reviews, reviewEvents, portalStaff, invoices, recipes, ingredients, movements, vaultFiles,
  ].filter((row) => !row.ok).map((row) => row.label + ": " + row.error);

  return {
    branchId: branch,
    asOfDate,
    sources,
    summary: summarizeCoverage(sources),
    wastage: wastageFromMovements(movements.ok ? movements.data : null, { asOfDate }),
    errors,
  };
}

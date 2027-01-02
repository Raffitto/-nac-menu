/**
 * Read-only immutable weekly / departmental reporting engine (Phase 1 Batch 1C).
 * Uses verified production columns only. Never writes, never synthesizes 0 for missing data.
 */

import { supabase } from "../../lib/supabase";
import {
  canAccessNav,
  hasPermission,
  isBranchAllowed,
  PERMISSIONS,
  resolveEffectiveBranch,
} from "../config/rbac";
import {
  UNAVAILABLE_LABEL,
  isVerifyTestRecord,
  toFiniteNumber,
} from "./liveCommercialDataService";
import {
  SALES_BASIS,
  exVatMinorFromGrossMinor,
  isCompletedOrder,
  isOpenOrder,
  vatMinorFromGrossMinor,
} from "./canonicalSalesBasis";
import { mapV3RecordsToJohnSheets, parseV3WastageWorkbook } from "./v3WastageWorkbookParser";
import { queryDeadline } from "./queryDeadline";
import { fetchAllPagedRows } from "./postgrestPagedQuery";
import { enrichReconciliationRows } from "./cashUpReconciliation";
import { calendarMenuRollup, readCalendarMenuReport } from "./calendarMenuRollup";

export const WEEKLY_REPORT_STATUS = "draft_requires_review";
export const BASIS_STATUS = "proposed_pending_finance_signoff";
export const RIYADH_TZ = "Asia/Riyadh";
export const BEVERAGE_CATEGORIES = Object.freeze(["coffee", "other_beverage"]);
export const WASTAGE_MOVEMENT_TYPES = Object.freeze(["disposal", "waste"]);
export const TRANSFER_MOVEMENT_TYPES = Object.freeze(["transfer_in", "transfer_out"]);
export const STAFF_FOOD_MOVEMENT_TYPES = Object.freeze(["staff_meal"]);

export const UNMAPPED_EXTERNAL_FEEDS = Object.freeze([
  { id: "budget_schedule", label: "Finance-approved daily budget schedule" },
  { id: "prior_year_foodics_daily", label: "Prior-year daily Foodics history" },
  { id: "sevenrooms", label: "SevenRooms actual reservations/covers/walk-ins" },
  { id: "delivery_missed_refused", label: "Delivery platform missed/refused orders" },
  { id: "google_rating", label: "Published Google rating/review count" },
  { id: "payroll_rent_opex", label: "Finance-approved payroll/rent/OpEx accruals" },
]);

const ORDER_SELECT =
  "source,source_order_id,source_revision,branch_id,business_date,covers,subtotal,discount,tax,net_sales,status,order_type";
const ITEM_SELECT =
  "branch_id,business_date,item_name,source_category,canonical_category,quantity,gross_amount,discount_amount,net_amount,status";
const OBS_SELECT =
  "branch_id,report_type,business_date,normalized_entity_label,metrics,is_current,business_key,metrics_fingerprint";
const RECON_SELECT =
  "branch_id,business_date,cash_up_sales,foodics_sales,absolute_difference,percentage_difference";
const REVIEW_SELECT = "branch_id,review_date,staff_name,review_count";
const GOOGLE_SNAPSHOT_SELECT = "branch_id,snapshot_date,rating,review_count";
const FRESHNESS_SELECT = "dataset,branch_id,data_through,last_success_at,status,quality";
const SYNC_SELECT = "report_type,branch_id,last_success_date,updated_at";
const MOVEMENT_SELECT =
  "id,branch_id,ingredient_id,movement_type,signed_canonical_quantity,canonical_unit,original_quantity,original_unit,unit_cost,total_cost,effective_at,created_at,notes,status,metadata";
const INVOICE_SELECT = "id,branch_id,invoice_number,invoice_date,notes,status,source_filename";
const RECIPE_SELECT = "id,name,recipe_type,output_quantity,output_unit,portion_count,portion_size,portion_unit,active,branch_id";
const INGREDIENT_SELECT =
  "id,canonical_name,human_code,category,base_inventory_unit,inventory_classification,inventory_family,active,recipe_cost_eligible,legitimate_zero_cost,branch_id";

export function riyadhIsoDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: RIYADH_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function parseIsoDate(value) {
  const iso = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(iso + "T12:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

export function addDaysIso(iso, days) {
  const date = parseIsoDate(iso);
  if (!date) return null;
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdaySunday0(iso) {
  const date = parseIsoDate(iso);
  if (!date) return null;
  return new Date(date + "T12:00:00Z").getUTCDay();
}

export function sundayWeekStart(iso) {
  const date = parseIsoDate(iso);
  if (!date) return null;
  return addDaysIso(date, -weekdaySunday0(date));
}

export function saturdayWeekEnding(iso) {
  const start = sundayWeekStart(iso);
  return start ? addDaysIso(start, 6) : null;
}

export function latestCompletedWeekEnding(now = new Date()) {
  const today = riyadhIsoDate(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: RIYADH_TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  const businessDate = hour < 3 ? addDaysIso(today, -1) : today;
  const weekday = weekdaySunday0(businessDate);
  // Saturday service isn't complete until Sunday 03:00 Riyadh.
  return addDaysIso(businessDate, -(weekday + 1));
}

export function defaultDepartmentWeek(now = new Date()) {
  const end = latestCompletedWeekEnding(now);
  const start = sundayWeekStart(end);
  return { start, end };
}

export function eachIsoDateInclusive(startIso, endIso) {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end || start > end) return [];
  const out = [];
  let cursor = start;
  while (cursor <= end) {
    out.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return out;
}

export function matchedPriorYearDate(iso) {
  const date = parseIsoDate(iso);
  if (!date) return null;
  const year = Number(date.slice(0, 4)) - 1;
  const monthDay = date.slice(5);
  if (monthDay === "02-29") return year + "-02-28";
  const candidate = year + "-" + monthDay;
  return parseIsoDate(candidate);
}

export function toHalalas(value) {
  if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !value.trim())) return null;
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

export function weightedAvgGuestMinor(netSalesMinor, guests) {
  if (netSalesMinor === null || netSalesMinor === undefined) return null;
  const g = toFiniteNumber(guests);
  if (g === null || g <= 0) return null;
  return Math.round(netSalesMinor / g);
}

export function weightedAvgCheckMinor(netSalesMinor, orders) {
  if (netSalesMinor === null || netSalesMinor === undefined) return null;
  const o = toFiniteNumber(orders);
  if (o === null || o <= 0) return null;
  return Math.round(netSalesMinor / o);
}

export function formatMinorSar(minor, { decimals = 2 } = {}) {
  if (minor === null || minor === undefined) return UNAVAILABLE_LABEL;
  const n = toFiniteNumber(minor);
  if (n === null) return UNAVAILABLE_LABEL;
  return (
    (n / 100).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }) + " SAR"
  );
}

export function coverageForDates(expectedDates, availableDateSet) {
  const expected = Array.isArray(expectedDates) ? expectedDates : [];
  const available = expected.filter((d) => availableDateSet && availableDateSet.has(d));
  const missing = expected.filter((d) => !availableDateSet || !availableDateSet.has(d));
  const complete = expected.length > 0 && missing.length === 0;
  return {
    expected: expected.length,
    available: available.length,
    missingDates: missing,
    coveredDates: available,
    complete,
    label:
      available.length +
      "/" +
      expected.length +
      " days covered" +
      (complete ? "" : " (incomplete period)"),
  };
}

function provenance({ source, revisionOrFreshness, unit, scope, coveredDays, exceptionStatus }) {
  return {
    source,
    revisionOrFreshness: revisionOrFreshness || UNAVAILABLE_LABEL,
    unit,
    scope,
    coveredDays,
    basisStatus: BASIS_STATUS,
    exceptionStatus: exceptionStatus || "none",
  };
}

function isVoided(status) {
  const s = String(status || "").toLowerCase();
  return s === "voided" || s === "cancelled" || s === "canceled" || s === "void";
}

export function detectOrderRevisionConflicts(rows) {
  const exceptions = [];
  const byOrder = new Map();
  for (const row of rows || []) {
    const key = String(row.source || "") + ":" + String(row.source_order_id || "");
    if (!row.source_order_id) continue;
    if (!byOrder.has(key)) byOrder.set(key, []);
    byOrder.get(key).push(row);
  }
  for (const [key, group] of byOrder.entries()) {
    const revisions = [...new Set(group.map((r) => String(r.source_revision || "")))];
    if (group.length > 1 && revisions.length > 1) {
      exceptions.push({
        type: "conflicting_revision",
        key,
        revisions,
        dates: [...new Set(group.map((r) => String(r.business_date || "").slice(0, 10)))],
      });
    } else if (group.length > 1) {
      exceptions.push({
        type: "duplicate_order",
        key,
        count: group.length,
        dates: [...new Set(group.map((r) => String(r.business_date || "").slice(0, 10)))],
      });
    }
  }
  return exceptions;
}

function latestRevisionRows(rows) {
  const chosen = new Map();
  const passthrough = [];
  for (const row of rows || []) {
    if (!row?.source_order_id) {
      passthrough.push(row);
      continue;
    }
    const key = String(row.source || "") + ":" + String(row.source_order_id);
    const prev = chosen.get(key);
    if (!prev) {
      chosen.set(key, row);
      continue;
    }
    const prevRev = String(prev.source_revision || "");
    const nextRev = String(row.source_revision || "");
    if (nextRev > prevRev) chosen.set(key, row);
  }
  return [...chosen.values(), ...passthrough];
}

function emptyMetric() {
  return {
    netSalesMinor: null,
    grossSalesMinor: null,
    vatMinor: null,
    guests: null,
    orders: null,
    discountMinor: null,
    discountExVatMinor: null,
    voidCount: null,
    openOrders: null,
    zeroValueCompletedOrders: null,
    avgGuestMinor: null,
    avgCheckMinor: null,
    basis: SALES_BASIS,
  };
}

export function aggregateOrdersForPeriod(rows, expectedDates, { completeRequired = true } = {}) {
  const expected = expectedDates || [];
  const expectedSet = new Set(expected);
  const conflicts = detectOrderRevisionConflicts(rows);
  const usable = latestRevisionRows(rows).filter((row) => expectedSet.has(String(row.business_date || "").slice(0, 10)));
  const byDate = new Map();
  for (const date of expected) {
    byDate.set(date, {
      grossSalesMinor: 0,
      guests: 0,
      orders: 0,
      discountMinor: 0,
      voidCount: 0,
      openOrders: 0,
      zeroValueCompletedOrders: 0,
      covered: false,
      invalidCompletedSales: 0,
      unknownStatusRows: 0,
      missingGuests: false,
      missingDiscount: false,
    });
  }

  for (const row of usable) {
    const date = String(row.business_date || "").slice(0, 10);
    const bucket = byDate.get(date);
    if (!bucket) continue;
    if (isVoided(row.status)) {
      bucket.voidCount += 1;
      continue;
    }
    if (isOpenOrder(row)) {
      bucket.openOrders += 1;
      continue;
    }
    if (!isCompletedOrder(row)) {
      bucket.unknownStatusRows += 1;
      continue;
    }
    const sales = toHalalas(row.net_sales);
    const guests = toFiniteNumber(row.covers);
    const discount = toHalalas(row.discount);
    if (sales === null) {
      bucket.invalidCompletedSales += 1;
      continue;
    }
    bucket.covered = true;
    bucket.grossSalesMinor += sales;
    if (sales === 0) bucket.zeroValueCompletedOrders += 1;
    if (guests !== null) bucket.guests += guests;
    else bucket.missingGuests = true;
    if (discount !== null) bucket.discountMinor += discount;
    else bucket.missingDiscount = true;
    bucket.orders += 1;
  }

  // Open, void-only or unknown-status rows are not proof that a business day
  // has closed with zero sales. If any completed amount is missing, exclude
  // the whole day from its verified subtotal rather than silently undercount.
  const availableDates = new Set([...byDate.entries()].filter(([, b]) =>
    b.covered && !b.invalidCompletedSales && !b.unknownStatusRows).map(([d]) => d));
  const incompleteEvidenceDates = [...byDate.entries()].filter(([, b]) =>
    b.invalidCompletedSales || b.unknownStatusRows || (!b.covered && (b.openOrders || b.voidCount)))
    .map(([date, b]) => ({ date, invalidCompletedSales: b.invalidCompletedSales, unknownStatusRows: b.unknownStatusRows, openOrders: b.openOrders, voidCount: b.voidCount }));
  if (incompleteEvidenceDates.length) conflicts.push({ type: "unverified_completed_sales_dates", dates: incompleteEvidenceDates });
  const coverage = coverageForDates(expected, availableDates);
  if (coverage.available === 0) {
    return {
      ...emptyMetric(),
      coverage,
      partial: null,
      completeRequired,
      conflicts,
    };
  }

  let grossSalesMinor = 0;
  let guests = 0;
  let orders = 0;
  let discountMinor = 0;
  let voidCount = 0;
  let openOrders = 0;
  let zeroValueCompletedOrders = 0;
  let missingGuests = false;
  let missingDiscount = false;
  for (const date of coverage.coveredDates) {
    const bucket = byDate.get(date);
    grossSalesMinor += bucket.grossSalesMinor;
    guests += bucket.guests;
    orders += bucket.orders;
    discountMinor += bucket.discountMinor;
    voidCount += bucket.voidCount;
    openOrders += bucket.openOrders;
    zeroValueCompletedOrders += bucket.zeroValueCompletedOrders;
    missingGuests ||= bucket.missingGuests;
    missingDiscount ||= bucket.missingDiscount;
  }

  if (missingGuests) guests = null;
  if (missingDiscount) discountMinor = null;

  const netSalesMinor = exVatMinorFromGrossMinor(grossSalesMinor);
  const vatMinor = vatMinorFromGrossMinor(grossSalesMinor);
  const discountExVatMinor = discountMinor === null ? null : exVatMinorFromGrossMinor(discountMinor);

  const partial = {
    netSalesMinor,
    grossSalesMinor,
    vatMinor,
    guests,
    orders,
    discountMinor,
    discountExVatMinor,
    voidCount,
    openOrders,
    zeroValueCompletedOrders,
    avgGuestMinor: weightedAvgGuestMinor(netSalesMinor, guests),
    avgCheckMinor: weightedAvgCheckMinor(netSalesMinor, orders),
    coveredDates: coverage.coveredDates,
    label: "Partial covered sum · " + coverage.coveredDates[0] + " to " + coverage.coveredDates[coverage.coveredDates.length - 1],
    basis: SALES_BASIS,
  };

  if (completeRequired && !coverage.complete) {
    return {
      netSalesMinor: null,
      grossSalesMinor: null,
      vatMinor: null,
      guests: null,
      orders: null,
      discountMinor: null,
      discountExVatMinor: null,
      voidCount: null,
      openOrders: null,
      zeroValueCompletedOrders: null,
      avgGuestMinor: null,
      avgCheckMinor: null,
      incompleteLabel: "Unavailable (incomplete: " + coverage.available + "/" + coverage.expected + " days)",
      coverage,
      partial,
      conflicts,
      basis: SALES_BASIS,
    };
  }

  return {
    netSalesMinor,
    grossSalesMinor,
    vatMinor,
    guests,
    orders,
    discountMinor,
    discountExVatMinor,
    voidCount,
    openOrders,
    zeroValueCompletedOrders,
    avgGuestMinor: weightedAvgGuestMinor(netSalesMinor, guests),
    avgCheckMinor: weightedAvgCheckMinor(netSalesMinor, orders),
    coverage,
    partial: coverage.complete ? null : partial,
    conflicts,
    basis: SALES_BASIS,
  };
}

function periodWindows(weekEnding) {
  const end = parseIsoDate(weekEnding);
  const start = sundayWeekStart(end);
  const weekDates = eachIsoDateInclusive(start, end);
  const year = end.slice(0, 4);
  const monthStart = end.slice(0, 8) + "01";
  const ytdStart = year + "-01-01";
  const lyEnd = matchedPriorYearDate(end);
  const lyMtdStart = lyEnd ? lyEnd.slice(0, 8) + "01" : null;
  const lyYtdStart = lyEnd ? lyEnd.slice(0, 4) + "-01-01" : null;
  const trendStart = addDaysIso(end, -89);
  return {
    week: { start, end, dates: weekDates },
    mtd: { start: monthStart, end, dates: eachIsoDateInclusive(monthStart, end) },
    ytd: { start: ytdStart, end, dates: eachIsoDateInclusive(ytdStart, end) },
    lyMtd: lyEnd ? { start: lyMtdStart, end: lyEnd, dates: eachIsoDateInclusive(lyMtdStart, lyEnd) } : null,
    lyYtd: lyEnd ? { start: lyYtdStart, end: lyEnd, dates: eachIsoDateInclusive(lyYtdStart, lyEnd) } : null,
    trend90: { start: trendStart, end, dates: eachIsoDateInclusive(trendStart, end) },
  };
}

/**
 * Read each period independently while avoiding overlapping order requests.
 * A slow prior-year archive cannot erase the selected week or the current MTD.
 */
export function planWeeklyOrderReads(windows) {
  const priorities = [
    ["commerce_orders", windows.week],
    ["commerce_orders_month_history", windows.mtd],
    ["commerce_orders_prior_month_history", windows.lyMtd],
    ["commerce_orders_history", windows.ytd],
    ["commerce_orders_prior_year_history", windows.lyYtd],
    ["commerce_orders_trend_history", windows.trend90],
  ];
  const planned = [];
  for (const [label, window] of priorities) {
    if (!window?.start || !window?.end) continue;
    let pieces = [{start:window.start,end:window.end}];
    for (const covered of planned) {
      pieces = pieces.flatMap((piece) => {
        if (covered.end < piece.start || covered.start > piece.end) return [piece];
        const remaining = [];
        if (covered.start > piece.start) remaining.push({start:piece.start,end:addDaysIso(covered.start,-1)});
        if (covered.end < piece.end) remaining.push({start:addDaysIso(covered.end,1),end:piece.end});
        return remaining;
      });
    }
    planned.push(...pieces.map((piece) => ({label,...piece})));
  }
  return planned;
}

/** Date-bound calendar-day rollup evidence, not the rolling 7-day RPC. */
export function weeklyMenuActivity(rows, branchId, expectedDates) {
  const result = calendarMenuRollup(rows, branchId, expectedDates);
  return {
    qrScans:result.qrScans,
    menuOpens:result.itemOpens,
    coverage:result.coverage,
    basis:result.basis,
    partial:result.partial ? {qrScans:result.partial.qrScans,menuOpens:result.partial.itemOpens} : null,
  };
}

/**
 * Source-reported cash-up net is evidence separate from completed-order sales.
 * Identical rounded duplicates collapse; conflicting values remain missing
 * until reconciled. No cross-source summing or inferred VAT conversion.
 */
export function cashUpArchiveEvidence(rows, branchId, windows) {
  const byDay = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const date = parseIsoDate(row?.period_start);
    const end = parseIsoDate(row?.period_end);
    const minor = toHalalas(row?.metric_value);
    if (row?.branch_id !== branchId || row?.metric_key !== "net_sales" || !date || date !== end || minor == null) continue;
    if (!byDay.has(date)) byDay.set(date,new Set());
    byDay.get(date).add(minor);
  }
  const forWindow = (window) => {
    const dates = window?.dates || [];
    const valid = new Set();
    const conflicts = [];
    let coveredNetMinor = 0;
    for (const date of dates) {
      const values = byDay.get(date);
      if (values?.size > 1) { conflicts.push(date); continue; }
      if (!values?.size) continue;
      valid.add(date);
      coveredNetMinor += [...values][0];
    }
    const coverage=coverageForDates(dates,valid);
    return {
      reportedNetMinor:coverage.complete?coveredNetMinor:null,
      coveredNetMinor:valid.size?coveredNetMinor:null,
      coverage, conflicts,
    };
  };
  return {
    source:"Vault cash-up records · source-reported Net Sales (separate from completed-order sales)",
    week:forWindow(windows.week),
    mtd:forWindow(windows.mtd),
    ytd:forWindow(windows.ytd),
    lyMtd:forWindow(windows.lyMtd),
    lyYtd:forWindow(windows.lyYtd),
  };
}

function metricNumber(metrics, keys) {
  if (!metrics || typeof metrics !== "object") return null;
  for (const key of keys) {
    const n = toFiniteNumber(metrics[key]);
    if (n !== null) return n;
  }
  return null;
}

function rankObservations(rows, reportType, { limit = 8, least = false } = {}) {
  const filtered = (rows || []).filter(
    (row) => row.report_type === reportType && row.is_current !== false,
  );
  const byLabel = new Map();
  const exceptions = [];
  for (const row of filtered) {
    const label = String(row.normalized_entity_label || "").trim();
    if (!label) continue;
    const key = label + ":" + String(row.business_date || "");
    if (byLabel.has(key) && byLabel.get(key).metrics_fingerprint !== row.metrics_fingerprint) {
      exceptions.push({ type: "conflicting_observation", key, reportType });
    }
    byLabel.set(key, row);
  }
  const totals = new Map();
  for (const row of byLabel.values()) {
    const label = String(row.normalized_entity_label || "").trim();
    const qty = metricNumber(row.metrics, ["quantity", "qty", "item_qty"]);
    const sales = metricNumber(row.metrics, ["net_sales", "sales", "amount"]);
    const prev = totals.get(label) || { label, quantity: 0, salesMinor: 0, hasQty: false, hasSales: false };
    if (qty !== null) {
      prev.quantity += qty;
      prev.hasQty = true;
    }
    if (sales !== null) {
      prev.salesMinor += toHalalas(sales) || 0;
      prev.hasSales = true;
    }
    totals.set(label, prev);
  }
  const list = [...totals.values()].map((item) => ({
    label: item.label,
    quantity: item.hasQty ? item.quantity : null,
    salesMinor: item.hasSales ? item.salesMinor : null,
  }));
  list.sort((a, b) => {
    const av = a.salesMinor ?? a.quantity ?? -Infinity;
    const bv = b.salesMinor ?? b.quantity ?? -Infinity;
    return least ? av - bv : bv - av;
  });
  return { items: list.slice(0, limit), exceptions };
}

function departmentForMovement(movement) {
  const metaDept = String(movement?.metadata?.department || movement?.metadata?.dept || "").trim().toUpperCase();
  if (metaDept === "BOH" || metaDept === "BAR") return metaDept;
  return null;
}

function itemClassForMovement(movement, ingredient, recipe) {
  const metaClass = String(movement?.metadata?.item_class || movement?.metadata?.itemClass || "").trim().toLowerCase();
  if (["menu", "product", "portion", "finished"].includes(metaClass)) return "finished";
  if (["production", "prep", "preparation"].includes(metaClass)) return "production";
  if (["raw", "raw_material", "ingredient"].includes(metaClass)) return "raw";
  const recipeType = String(recipe?.recipe_type || "").toLowerCase();
  if (recipeType === "menu_item" || recipeType === "direct_stock") return "finished";
  if (recipeType === "preparation" || recipeType === "sub_recipe") return "production";
  const classification = String(ingredient?.inventory_classification || "").toLowerCase();
  if (classification === "preparation") return "production";
  if (classification === "food_ingredient") return "raw";
  return null;
}

function sourceQuantity(movement) {
  const original = toFiniteNumber(movement?.original_quantity);
  if (original !== null) return Math.abs(original);
  const canonical = toFiniteNumber(movement?.signed_canonical_quantity);
  return canonical === null ? null : Math.abs(canonical);
}

function sourceUnit(movement, ingredient) {
  return movement?.original_unit || movement?.canonical_unit || ingredient?.base_inventory_unit || null;
}

function sourceSku(ingredient) {
  const sku = ingredient?.human_code;
  return sku ? String(sku) : "";
}

function transferDestination(movement) {
  return (
    movement?.metadata?.destination ||
    movement?.metadata?.transfer_to ||
    movement?.metadata?.to_branch ||
    movement?.metadata?.to ||
    null
  );
}

function emptyDayMap(weekDates) {
  return Object.fromEntries((weekDates || []).map((d) => [d, null]));
}

function johnSheetKey(department, itemClass, movementKind) {
  if (movementKind === "staff_food") return department === "BOH" ? "boh_staff_food" : null;
  if (department === "BOH" && movementKind === "waste" && itemClass === "finished") return "boh_menu_waste";
  if (department === "BOH" && movementKind === "waste" && itemClass === "production") return "boh_production_waste";
  if (department === "BOH" && movementKind === "waste" && itemClass === "raw") return "boh_raw_waste";
  if (department === "BOH" && movementKind === "transfer" && itemClass === "production") return "boh_production_transfer";
  if (department === "BOH" && movementKind === "transfer" && itemClass === "raw") return "boh_raw_transfer";
  if (department === "BAR" && movementKind === "waste" && itemClass === "finished") return "bar_products_waste";
  if (department === "BAR" && movementKind === "waste" && itemClass === "production") return "bar_production_waste";
  if (department === "BAR" && movementKind === "waste" && itemClass === "raw") return "bar_raw_waste";
  if (department === "BAR" && movementKind === "transfer" && itemClass === "production") return "bar_production_transfer";
  if (department === "BAR" && movementKind === "transfer" && itemClass === "raw") return "bar_raw_transfer";
  return null;
}

function movementKind(type) {
  const value = String(type || "");
  if (WASTAGE_MOVEMENT_TYPES.includes(value)) return "waste";
  if (TRANSFER_MOVEMENT_TYPES.includes(value)) return "transfer";
  if (STAFF_FOOD_MOVEMENT_TYPES.includes(value)) return "staff_food";
  return null;
}

export function buildStockPack({ movements, ingredients, recipes, invoices, weekDates, branchId, v3Wastage = null }) {
  const ingredientById = new Map((ingredients || []).map((row) => [row.id, row]));
  const recipeById = new Map((recipes || []).map((row) => [row.id, row]));
  const hygiene = [];
  const legitimate = [];
  for (const row of movements || []) {
    if (isVerifyTestRecord(row) || String(row.notes || "").toLowerCase().includes("verify")) {
      hygiene.push({ table: "inventory_movements", id: row.id, reason: "VERIFY/test candidate" });
      continue;
    }
    legitimate.push(row);
  }
  for (const row of invoices || []) {
    if (isVerifyTestRecord(row)) {
      hygiene.push({ table: "inventory_invoices", id: row.id, reason: "VERIFY/test candidate" });
    }
  }

  const weekSet = new Set(weekDates);
  const inWeek = legitimate.filter((row) => weekSet.has(String(row.business_date || "").slice(0, 10)));
  const classificationExceptions = [];
  const sheets = {
    boh_menu_waste: new Map(),
    boh_production_waste: new Map(),
    boh_raw_waste: new Map(),
    boh_production_transfer: new Map(),
    boh_raw_transfer: new Map(),
    boh_staff_food: new Map(),
    bar_products_waste: new Map(),
    bar_production_waste: new Map(),
    bar_raw_waste: new Map(),
    bar_production_transfer: new Map(),
    bar_raw_transfer: new Map(),
  };

  function upsertWasteOrTransfer(sheetKey, row, ingredient, kind) {
    const date = String(row.business_date || "").slice(0, 10);
    const dest = kind === "transfer" ? transferDestination(row) : null;
    const unit = sourceUnit(row, ingredient);
    const key = [ingredient?.canonical_name || row.ingredient_id, sourceSku(ingredient), unit || "", dest || ""].join("|");
    if (!sheets[sheetKey].has(key)) {
      sheets[sheetKey].set(key, {
        item: ingredient?.canonical_name || "",
        sku: sourceSku(ingredient),
        unit: unit || "",
        reason: row.reason_code || row.notes || "",
        destination: dest,
        days: emptyDayMap(weekDates),
        destinationsByDay: Object.fromEntries((weekDates || []).map((d) => [d, ""])),
      });
    }
    const entry = sheets[sheetKey].get(key);
    const qty = sourceQuantity(row);
    if (qty !== null) {
      entry.days[date] = (entry.days[date] || 0) + qty;
    }
    if (kind === "transfer" && dest) {
      entry.destinationsByDay[date] = dest;
    }
    if (!entry.reason && (row.reason_code || row.notes)) {
      entry.reason = row.reason_code || row.notes;
    }
  }

  function upsertStaffFood(row, ingredient) {
    const unit = sourceUnit(row, ingredient);
    const unitCost = toFiniteNumber(row.unit_cost);
    const key = [ingredient?.canonical_name || row.ingredient_id, sourceSku(ingredient), unit || "", unitCost == null ? "" : String(unitCost)].join("|");
    if (!sheets.boh_staff_food.has(key)) {
      sheets.boh_staff_food.set(key, {
        item: ingredient?.canonical_name || "",
        sku: sourceSku(ingredient),
        unitPrice: unitCost,
        unit,
        qty: 0,
      });
    }
    const entry = sheets.boh_staff_food.get(key);
    const qty = sourceQuantity(row);
    if (qty !== null) entry.qty += qty;
  }

  for (const row of inWeek) {
    const kind = movementKind(row.movement_type);
    if (!kind) continue;
    const ingredient = ingredientById.get(row.ingredient_id);
    const recipe = recipeById.get(row.metadata?.recipe_id);
    const department = departmentForMovement(row);
    const itemClass = itemClassForMovement(row, ingredient, recipe);
    if (!department) {
      classificationExceptions.push({
        type: "unmapped_department",
        id: row.id,
        item: ingredient?.canonical_name || null,
      });
      continue;
    }
    if (kind !== "staff_food" && !itemClass) {
      classificationExceptions.push({
        type: "unmapped_item_class",
        id: row.id,
        department,
        item: ingredient?.canonical_name || null,
      });
      continue;
    }
    if (kind === "staff_food" && department !== "BOH") {
      classificationExceptions.push({
        type: "staff_food_outside_boh",
        id: row.id,
        department,
      });
      continue;
    }
    const sheetKey = johnSheetKey(department, itemClass, kind);
    if (!sheetKey) {
      classificationExceptions.push({
        type: "unmapped_john_sheet",
        id: row.id,
        department,
        itemClass,
        kind,
      });
      continue;
    }
    if (kind === "staff_food") upsertStaffFood(row, ingredient);
    else upsertWasteOrTransfer(sheetKey, row, ingredient, kind);
  }

  function packFor(types, departmentFilter) {
    const rows = inWeek.filter((row) => {
      if (!types.includes(String(row.movement_type || ""))) return false;
      if (!departmentFilter) return true;
      return departmentForMovement(row) === departmentFilter;
    });
    if (!rows.length) {
      return {
        status: movements ? "covered_empty" : "unavailable",
        coveredRows: movements ? 0 : null,
        sections: [],
        label: movements ? "0 covered rows" : UNAVAILABLE_LABEL,
      };
    }
    return {
      status: "live",
      coveredRows: rows.length,
      sections: rows.map((row) => {
        const ingredient = ingredientById.get(row.ingredient_id);
        return {
          department: departmentForMovement(row) || "Unmapped department",
          item: ingredient?.canonical_name || UNAVAILABLE_LABEL,
          unit: sourceUnit(row, ingredient) || UNAVAILABLE_LABEL,
          quantity: sourceQuantity(row),
        };
      }),
      label: rows.length + " covered rows",
    };
  }

  const john = {};
  for (const [key, map] of Object.entries(sheets)) {
    john[key] = [...map.values()];
  }

  let source = "inventory_movements";
  let v3Exceptions = [];
  if (v3Wastage?.ok && Array.isArray(v3Wastage.records)) {
    const mapped = mapV3RecordsToJohnSheets(v3Wastage.records, weekDates);
    // John's official V3 workflow is a single source: an empty V3 category
    // cannot silently pull unrelated inventory movements into the workbook.
    for (const key of Object.keys(john)) john[key] = mapped.sheets[key] || [];
    v3Exceptions = mapped.exceptions;
    source = "v3_wastage_workbook";
  }

  const mappedEntryDates = [...new Set(Object.values(john).flatMap((rows) =>
    rows.flatMap((row) => Object.entries(row.days || {})
      .filter(([date, qty]) => weekSet.has(date) && qty != null)
      .map(([date]) => date)),
  ))].sort();
  const lastMappedEntryDate = source === "v3_wastage_workbook" ? mappedEntryDates.at(-1) || null : null;
  const v3Count = source === "v3_wastage_workbook"
    ? Object.values(john).reduce((sum, rows) => sum + rows.length, 0)
    : 0;

  return {
    weekStart: weekDates[0] || null,
    weekEnding: weekDates[weekDates.length - 1] || null,
    days: weekDates,
    wastage: packFor(WASTAGE_MOVEMENT_TYPES),
    transfer: packFor(TRANSFER_MOVEMENT_TYPES),
    staffFood: packFor(STAFF_FOOD_MOVEMENT_TYPES, "BOH"),
    john,
    source,
    lastMappedEntryDate,
    mappedEntryDates,
    classificationExceptions: [...classificationExceptions, ...v3Exceptions],
    coverageLabel: source === "v3_wastage_workbook"
      ? v3Count
        ? v3Count + " V3 departmental item rows mapped to John's sheets"
        : "No V3 entries mapped in the selected department range"
      : movements
      ? inWeek.length
        ? inWeek.length + " verified weekly movements"
        : "No verified entries for this week"
      : UNAVAILABLE_LABEL,
    hygiene: {
      flaggedCount: hygiene.length,
      legitimateMovementCount: legitimate.length,
      candidates: hygiene,
    },
    branchId,
  };
}

export const MAPPED_BEVERAGE_BASIS =
  "Mapped completed Foodics item-line subtotal, Ex-VAT (stored VAT-inclusive line amount ÷ 1.15). " +
  "Unclassified items, unmapped discounts and order-total reconciliation are not included; not a complete beverage sales total.";

export function beverageSales(items, expectedDates, branchId = null) {
  const expectedSet = new Set(expectedDates);
  const scoped = Array.isArray(items) ? items.filter((row) =>
    (!branchId || row.branch_id === branchId) &&
    expectedSet.has(String(row.business_date || "").slice(0, 10))) : [];
  const completed = scoped.filter(isCompletedOrder);
  const dates = new Set();
  let mappedRows = 0;
  let unclassifiedRows = 0;
  let missingAmountRows = 0;
  let mappedGrossMinor = 0;

  for (const row of completed) {
    const category = String(row.canonical_category || row.source_category || "").trim().toLowerCase();
    const amount = toHalalas(row.net_amount);
    if (amount !== null) dates.add(String(row.business_date).slice(0, 10));
    else missingAmountRows += 1;
    if (BEVERAGE_CATEGORIES.includes(category)) {
      if (amount !== null) {
        mappedRows += 1;
        mappedGrossMinor += amount;
      }
    } else if (!["food", "dessert"].includes(category)) {
      unclassifiedRows += 1;
    }
  }

  const dateCoverage = coverageForDates(expectedDates, dates);
  const coverage = {
    ...dateCoverage,
    label: dateCoverage.available + "/" + dateCoverage.expected + " dates with completed item-line evidence",
  };
  const partialMinor = mappedRows > 0 ? exVatMinorFromGrossMinor(mappedGrossMinor) : null;
  return {
    // Even complete date coverage is only coverage of retrieved item lines,
    // not proof of a reconciled beverage revenue total.
    netSalesMinor: null,
    partialMinor,
    coverage,
    status: partialMinor === null ? "unavailable" : "partial",
    basis: MAPPED_BEVERAGE_BASIS,
    mappedRows,
    unclassifiedRows,
    missingAmountRows,
    excludedNonCompletedRows: scoped.length - completed.length,
    reason: partialMinor === null
      ? "No verified mapped completed beverage line subtotal for this range."
      : "The mapped Ex-VAT subtotal is separate evidence, not a financial total.",
  };
}

function recipeCoverage(recipes, ingredients) {
  const activeRecipes = (recipes || []).filter((r) => r.active === true);
  const activeIngredients = (ingredients || []).filter((r) => r.active === true);
  const costGaps = activeIngredients.filter(
    (row) => row.recipe_cost_eligible === true && row.legitimate_zero_cost !== true,
  );
  return {
    activeRecipeCount: recipes ? activeRecipes.length : null,
    activeIngredientCount: ingredients ? activeIngredients.length : null,
    costGapCount: ingredients ? costGaps.length : null,
    costGapNote:
      "Ingredient cost amounts are Unavailable until a verified cost feed is connected. Count is eligibility-only.",
  };
}

export function assertReportAccess({ profile, branchId, navId = "weekly-reports", exportRequired = false }) {
  if (!profile) return { ok: false, reason: "No RBAC profile." };
  const navOk = canAccessNav(profile, navId) || canAccessNav(profile, "reports");
  if (!navOk) return { ok: false, reason: "Reports access is not enabled for this role." };
  if (exportRequired && !hasPermission(profile, PERMISSIONS.EXPORT_DATA) && !hasPermission(profile, PERMISSIONS.VIEW_REPORTS)) {
    return { ok: false, reason: "Export is not enabled for this role." };
  }
  const requested = String(branchId || "khobar").trim().toLowerCase();
  if (!isBranchAllowed(profile, requested)) {
    return { ok: false, reason: "Branch is outside the authorized scope." };
  }
  const effective = resolveEffectiveBranch(profile, requested);
  if (!effective || !isBranchAllowed(profile, effective)) {
    return { ok: false, reason: "Branch is outside the authorized scope." };
  }
  return { ok: true, branchId: effective };
}

function stockProvenance(stock, branchId) {
  return provenance({
    source: stock.source,
    revisionOrFreshness: stock.mappedEntryDates.at(-1) || null,
    unit: "source units",
    scope: branchId,
    coveredDays: { expected: stock.days.length, available: stock.mappedEntryDates.length, note: "Days with mapped entries; no activity does not prove zero or full coverage." },
    exceptionStatus: stock.hygiene.flaggedCount || stock.classificationExceptions.length ? "exceptions_present" : "none",
  });
}

function freezeSnapshot(snapshot) {
  return Object.freeze(JSON.parse(JSON.stringify(snapshot)));
}

export function applyV3WastageToSnapshot(snapshot, parsed, range = {}) {
  if (!snapshot || !parsed?.ok) return snapshot;
  const start = range.deptStartDate || snapshot.weekStart;
  const end = range.deptEndDate || snapshot.weekEnding;
  const weekDates = eachIsoDateInclusive(start, end);
  const stock = buildStockPack({
    movements: [],
    ingredients: [],
    recipes: [],
    invoices: [],
    weekDates,
    branchId: snapshot.branchId,
    v3Wastage: parsed,
  });
  const next = JSON.parse(JSON.stringify(snapshot));
  next.stock = stock;
  next.provenance.stock = stockProvenance(stock, snapshot.branchId);
  next.v3Binding = {
    branchId: snapshot.branchId,
    managementWeekStart: snapshot.weekStart,
    managementWeekEnd: snapshot.weekEnding,
    deptStartDate: start,
    deptEndDate: end,
    rowCount: Array.isArray(parsed.records) ? parsed.records.filter((row) => weekDates.includes(row.date)).length : 0,
    pendingExcludedCount: parsed.pendingExcludedCount || 0,
    unverifiedBlankStatusCount: parsed.unverifiedBlankStatusCount || 0,
  };
  if (parsed.exceptions?.length) {
    next.exceptions = [...(next.exceptions || []), ...parsed.exceptions];
  }
  next.departmental = buildDepartmentalPacks(next);
  return freezeSnapshot(next);
}

/** A public rating is a point-in-time stock, not a weekly review count. */
export function googleReputationAtWeekEnd(rows, branchId, weekEnd) {
  const candidates = (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const date = parseIsoDate(row?.snapshot_date);
    const rating = toFiniteNumber(row?.rating);
    const count = toFiniteNumber(row?.review_count);
    if (row?.branch_id !== branchId || !date || date > weekEnd || rating == null || rating < 1 || rating > 5) return [];
    return [{ date, rating, count: count != null && Number.isInteger(count) && count >= 0 ? count : null }];
  }).sort((a, b) => b.date.localeCompare(a.date));
  return candidates[0] || null;
}

export function buildWeeklySnapshotFromSources({
  branchId = "khobar",
  weekEnding,
  sources = {},
  generatedAt = new Date().toISOString(),
} = {}) {
  const end = parseIsoDate(weekEnding) || latestCompletedWeekEnding();
  const windows = periodWindows(end);
  const orders = Array.isArray(sources.orders) ? sources.orders : null;
  const items = Array.isArray(sources.orderItems) ? sources.orderItems : null;
  const observations = Array.isArray(sources.observations) ? sources.observations : [];
  const reconciliation = Array.isArray(sources.reconciliation) ? sources.reconciliation : [];
  const reviews = Array.isArray(sources.reviews) ? sources.reviews : [];
  const exceptions = [];

  const week = orders ? aggregateOrdersForPeriod(orders, windows.week.dates) : { ...emptyMetric(), coverage: coverageForDates(windows.week.dates, new Set()) };
  const mtd = orders ? aggregateOrdersForPeriod(orders, windows.mtd.dates) : { ...emptyMetric(), coverage: coverageForDates(windows.mtd.dates, new Set()) };
  const ytd = orders ? aggregateOrdersForPeriod(orders, windows.ytd.dates) : { ...emptyMetric(), coverage: coverageForDates(windows.ytd.dates, new Set()) };
  const lyMtd = orders && windows.lyMtd ? aggregateOrdersForPeriod(orders, windows.lyMtd.dates) : { ...emptyMetric(), coverage: { expected: windows.lyMtd?.dates.length || 0, available: 0, complete: false, label: UNAVAILABLE_LABEL, coveredDates: [], missingDates: windows.lyMtd?.dates || [] } };
  const lyYtd = orders && windows.lyYtd ? aggregateOrdersForPeriod(orders, windows.lyYtd.dates) : { ...emptyMetric(), coverage: { expected: windows.lyYtd?.dates.length || 0, available: 0, complete: false, label: UNAVAILABLE_LABEL, coveredDates: [], missingDates: windows.lyYtd?.dates || [] } };

  exceptions.push(...(week.conflicts || []));

  const trend = windows.trend90.dates.map((date) => {
    const day = orders ? aggregateOrdersForPeriod(orders, [date], { completeRequired: false }) : emptyMetric();
    return {
      date,
      netSalesMinor: day.netSalesMinor,
      guests: day.guests,
      orders: day.orders,
    };
  });

  const topSellers = rankObservations(observations, "menu_engineering", { limit: 8, least: false });
  const leastSellers = rankObservations(observations, "menu_engineering", { limit: 8, least: true });
  const creators = rankObservations(observations, "sales_by_creator", { limit: 8, least: false });
  exceptions.push(...topSellers.exceptions, ...creators.exceptions);

  const reconRows = reconciliation.filter((row) => windows.week.dates.includes(String(row.business_date || "").slice(0, 10)));
  const reconDates = new Set(reconRows.map((row) => String(row.business_date || "").slice(0, 10)));
  const reconCoverage = coverageForDates(windows.week.dates, reconDates);

  const reviewCount = reviews
    .filter((row) => windows.week.dates.includes(String(row.review_date || "").slice(0, 10)))
    .reduce((sum, row) => {
      const n = toFiniteNumber(row.review_count);
      return n === null ? sum : sum + n;
    }, 0);
  const reviewDates = new Set(
    reviews.map((row) => String(row.review_date || "").slice(0, 10)).filter((d) => windows.week.dates.includes(d)),
  );

  const stock = buildStockPack({
    movements: sources.movements,
    ingredients: sources.ingredients,
    recipes: sources.recipes,
    invoices: sources.invoices,
    weekDates: windows.week.dates,
    branchId,
    v3Wastage: sources.v3Wastage || null,
  });
  if (stock.hygiene.flaggedCount) {
    exceptions.push({
      type: "hygiene_verify_candidates",
      count: stock.hygiene.flaggedCount,
      ids: stock.hygiene.candidates.map((c) => c.id),
    });
  }
  if (stock.classificationExceptions.length) {
    exceptions.push(...stock.classificationExceptions);
  }

  const recipes = recipeCoverage(sources.recipes, sources.ingredients);
  const beverage = beverageSales(items, windows.week.dates, branchId);
  const menuActivity = {...weeklyMenuActivity(sources.menuRollupRows, branchId, windows.week.dates), reason:sources.menuRollupReason || null};

  const freshness = Array.isArray(sources.freshness) ? sources.freshness : [];
  const ordersFresh = freshness.find((row) => row.dataset === "orders")?.data_through || null;

  const google = googleReputationAtWeekEnd(sources.googleSnapshots, branchId, windows.week.end);
  const unmapped = UNMAPPED_EXTERNAL_FEEDS.filter((feed) => feed.id !== "google_rating" || !google).map((feed) => ({
    ...feed,
    status: feed.id === "google_rating"
      ? UNAVAILABLE_LABEL + " — no verified stored snapshot on or before the selected week end"
      : UNAVAILABLE_LABEL + " — source not connected",
  }));
  if (lyYtd.coverage.available === 0) {
    unmapped.find((f) => f.id === "prior_year_foodics_daily").status = UNAVAILABLE_LABEL + " — source not connected";
  }

  const snapshot = {
    status: WEEKLY_REPORT_STATUS,
    publishAllowed: false,
    branchId,
    weekStart: windows.week.start,
    weekEnding: windows.week.end,
    generatedAt,
    timezone: RIYADH_TZ,
    windows,
    commercial: {
      week,
      mtd,
      ytd,
      lyMtd,
      lyYtd,
      budgetVariance: null,
      trend90: trend,
    },
    sellers: {
      top: topSellers.items,
      least: leastSellers.items,
      creators: creators.items,
    },
    reconciliation: {
      rows: reconRows,
      coverage: reconCoverage,
    },
    cashUpEvidence: cashUpArchiveEvidence(sources.cashUpNetRows,branchId,windows),
    reviews: {
      trackedStaffReviewCount: reviewDates.size ? reviewCount : null,
      redirectCount: null, // staff review tracking is not actual QR redirect telemetry
      coverage: coverageForDates(windows.week.dates, reviewDates),
      googleRating: google?.rating ?? null,
      googleReviewCount: google?.count ?? null,
      googleSnapshotDate: google?.date ?? null,
    },
    reception: {
      ...menuActivity,
      reservations: null,
    },
    beverage,
    stock,
    recipes,
    exceptions,
    unmappedFeeds: unmapped,
    provenance: {
      commercial: provenance({
        source: "commerce_orders",
        revisionOrFreshness: ordersFresh,
        unit: "halala",
        scope: branchId,
        coveredDays: week.coverage,
        exceptionStatus: exceptions.length ? "exceptions_present" : "none",
      }),
      stock: stockProvenance(stock, branchId),
    },
  };

  snapshot.departmental = buildDepartmentalPacks(snapshot);
  snapshot.v3Wastage = sources.v3Wastage?.ok ? sources.v3Wastage : null;
  return freezeSnapshot(snapshot);
}

const WASTAGE_V3_FACT_SELECT =
  "id,file_id,branch_id,report_type,metric_key,metric_value,dimensions,period_start,period_end,archived_at";
const WASTAGE_V3_FILE_SELECT =
  "id,title,original_filename,storage_bucket,storage_path,primary_branch_id,report_type,status,updated_at";

export function wastageV3ParsedFromFacts(facts = []) {
  const records = [];
  let pendingExcludedCount = 0;
  let unverifiedBlankStatusCount = 0;
  for (const fact of facts || []) {
    const dimensions = fact?.dimensions || {};
    if (dimensions.pendingExcludedCount != null) pendingExcludedCount = Number(dimensions.pendingExcludedCount) || 0;
    if (dimensions.unverifiedBlankStatusCount != null) {
      unverifiedBlankStatusCount = Number(dimensions.unverifiedBlankStatusCount) || 0;
    }
    if (dimensions.record && typeof dimensions.record === "object") records.push(dimensions.record);
  }
  if (!records.length) {
    return { ok: false, error: "No wastage_v3 facts available.", records: [], exceptions: [] };
  }
  return {
    ok: true,
    error: null,
    records,
    exceptions: [],
    pendingExcludedCount,
    unverifiedBlankStatusCount,
    source: "vault_wastage_v3_facts",
  };
}

async function loadLatestWastageV3Dataset(client, branch) {
  if (!client) return null;

  const factsRes = await fetchAllPagedRows(() =>
    client
      .from("ask_nac_structured_facts")
      .select(WASTAGE_V3_FACT_SELECT)
      .eq("branch_id", branch)
      .eq("report_type", "wastage_v3")
      .is("archived_at", null)
      .order("period_start", { ascending: true })
      .order("id", { ascending: true }),
  );
  if (!factsRes.error && Array.isArray(factsRes.data) && factsRes.data.length) {
    const parsed = wastageV3ParsedFromFacts(factsRes.data);
    if (parsed.ok) return parsed;
  }

  const filesRes = await safeQuery("ask_nac_files", () =>
    client
      .from("ask_nac_files")
      .select(WASTAGE_V3_FILE_SELECT)
      .eq("primary_branch_id", branch)
      .eq("report_type", "wastage_v3")
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(1),
  );
  const file = filesRes.ok && Array.isArray(filesRes.data) ? filesRes.data[0] : null;
  if (!file?.storage_path || typeof client.storage?.from !== "function") return null;

  try {
    const bucket = file.storage_bucket || "ask-nac-vault-originals";
    const downloaded = await client.storage.from(bucket).download(file.storage_path);
    if (downloaded?.error || !downloaded?.data) return null;
    const buffer = typeof downloaded.data.arrayBuffer === "function"
      ? await downloaded.data.arrayBuffer()
      : downloaded.data;
    const parsed = await parseV3WastageWorkbook(buffer);
    if (!parsed?.ok) return null;
    return { ...parsed, source: "vault_wastage_v3_file", fileId: file.id };
  } catch {
    return null;
  }
}

export function buildDepartmentalPacks(snapshot) {
  const week = snapshot.commercial.week;
  return {
    notice: "Proposed Departmental Pack (pending owner/Finance KPI signoff)",
    gm: {
      title: "GM",
      netSalesMinor: week.netSalesMinor,
      coverage: week.coverage,
      reconciliation: snapshot.reconciliation.coverage.label,
      financeReadiness: "P&L unmapped lines Unavailable pending Finance signoff",
      exceptions: snapshot.exceptions.length,
    },
    foh: {
      title: "FOH",
      netSalesMinor: week.netSalesMinor,
      orders: week.orders,
      guests: week.guests,
      avgCheckMinor: week.avgCheckMinor,
      avgGuestMinor: week.avgGuestMinor,
      discountMinor: week.discountMinor,
      voidCount: week.voidCount,
      creators: snapshot.sellers.creators,
    },
    reception: {
      title: "Reception",
      qrScans: snapshot.reception.qrScans,
      menuOpens: snapshot.reception.menuOpens,
      menuAnalyticsCoverage: snapshot.reception.coverage?.label || UNAVAILABLE_LABEL,
      menuAnalyticsBasis: [snapshot.reception.basis,snapshot.reception.reason].filter(Boolean).join(" · ") || UNAVAILABLE_LABEL,
      trackedStaffReviewCount: snapshot.reviews.trackedStaffReviewCount ?? null,
      staffReviewTrackingCoverage: snapshot.reviews.coverage?.label || UNAVAILABLE_LABEL,
      googleRating: snapshot.reviews.googleRating ?? null,
      googleReviewCount: snapshot.reviews.googleReviewCount ?? null,
      googleSnapshotDate: snapshot.reviews.googleSnapshotDate ?? null,
      reservations: null,
    },
    boh: {
      title: "BOH",
      wastage: snapshot.stock.john.boh_menu_waste.length + snapshot.stock.john.boh_production_waste.length + snapshot.stock.john.boh_raw_waste.length,
      transfer: snapshot.stock.john.boh_production_transfer.length + snapshot.stock.john.boh_raw_transfer.length,
      staffFood: snapshot.stock.john.boh_staff_food.length,
      recipes: snapshot.recipes,
    },
    bar: {
      title: "Bar",
      // Department dates can differ from the management-week sales query.
      // Never print a management-week beverage value beneath another range.
      beverageSalesMinor: null,
      mappedBeverageExVatSubtotal: snapshot.stock.weekStart === snapshot.weekStart && snapshot.stock.weekEnding === snapshot.weekEnding
        ? formatMinorSar(snapshot.beverage?.partialMinor) : UNAVAILABLE_LABEL,
      beverageStatus: snapshot.stock.weekStart === snapshot.weekStart && snapshot.stock.weekEnding === snapshot.weekEnding
        ? snapshot.beverage?.status || "unavailable" : "unavailable",
      beverageScope: snapshot.weekStart + " to " + snapshot.weekEnding,
      beverageCoverage: snapshot.stock.weekStart === snapshot.weekStart && snapshot.stock.weekEnding === snapshot.weekEnding
        ? snapshot.beverage?.coverage?.label || UNAVAILABLE_LABEL : "Department dates differ from the management-week sales query.",
      beverageBasis: snapshot.beverage?.basis || MAPPED_BEVERAGE_BASIS,
      unclassifiedBeverageSourceRows: snapshot.stock.weekStart === snapshot.weekStart && snapshot.stock.weekEnding === snapshot.weekEnding
        ? snapshot.beverage?.unclassifiedRows ?? null : null,
      wastage: snapshot.stock.john.bar_products_waste.length + snapshot.stock.john.bar_production_waste.length + snapshot.stock.john.bar_raw_waste.length,
      transfer: snapshot.stock.john.bar_production_transfer.length + snapshot.stock.john.bar_raw_transfer.length,
      payroll: null,
    },
  };
}

async function safeQuery(label, runner) {
  try {
    const res = await queryDeadline(runner, label.startsWith("commerce_orders_") && label.endsWith("_history") ? 12000 : 8000);
    if (res?.truncated) throw new Error("Source row limit reached; results incomplete.");
    if (res && res.error) {
      return { ok: false, data: null, error: res.error.message || String(res.error), label };
    }
    return { ok: true, data: res ? res.data : null, error: null, label };
  } catch (err) {
    return { ok: false, data: null, error: err?.message || String(err), label };
  }
}

export async function fetchWeeklyReportingSnapshot({
  branchId = "khobar",
  weekEnding,
  profile,
  getProfile,
  client = supabase,
  exportRequired = false,
  onPartialSnapshot,
} = {}) {
  const readProfile = () => (typeof getProfile === "function" ? getProfile() : profile);
  const before = assertReportAccess({ profile: readProfile(), branchId, exportRequired });
  if (!before.ok) {
    return { ok: false, suppressed: true, reason: before.reason, snapshot: null };
  }
  const branch = before.branchId;
  const end = parseIsoDate(weekEnding) || latestCompletedWeekEnding();
  const windows = periodWindows(end);
  const orderWindows = planWeeklyOrderReads(windows);

  if (!client) {
    return {
      ok: true,
      snapshot: buildWeeklySnapshotFromSources({ branchId: branch, weekEnding: end, sources: {} }),
    };
  }

  const orderPromises = orderWindows.map(async (range) => {
    const result = await safeQuery(range.label, () =>
      fetchAllPagedRows(() => client.from("commerce_orders").select(ORDER_SELECT).eq("branch_id", branch)
        .gte("business_date", range.start).lte("business_date", range.end)
        .order("business_date", { ascending: true }).order("source", { ascending:true })
        .order("source_order_id", { ascending: true }).order("source_revision", { ascending:true })),
    );
    return {...result, range};
  });
  const verifiedOrders = (results) => {
    const successful = results.filter((result) => result.ok);
    return successful.length ? successful.flatMap(({data,range}) =>
      (data || []).filter((row) => row.branch_id === branch && parseIsoDate(row.business_date) >= range.start && parseIsoDate(row.business_date) <= range.end)
    ) : null;
  };
  // Publish an explicitly incomplete revenue-only snapshot as soon as current
  // week and MTD settle. Export controls stay gated until the full snapshot.
  if (typeof onPartialSnapshot === "function") {
    Promise.all(orderPromises.filter((_, i) => ["commerce_orders","commerce_orders_month_history"].includes(orderWindows[i].label)))
      .then((revenueResults) => {
        const access = assertReportAccess({profile:readProfile(),branchId:branch,exportRequired});
        if (!access.ok || access.branchId !== branch) return;
        const orders = verifiedOrders(revenueResults);
        if (!orders?.length) return;
        const partial = buildWeeklySnapshotFromSources({branchId:branch,weekEnding:end,sources:{orders}});
        onPartialSnapshot(freezeSnapshot({...partial,pendingSources:true}));
      }).catch(() => {});
  }
  const [
    orderReads,
    itemsRes,
    obsRes,
    reconRes,
    reviewRes,
    googleSnapshotRes,
    freshnessRes,
    syncRes,
    movementsRes,
    invoicesRes,
    recipesRes,
    ingredientsRes,
    menuRollupRes,
    cashUpNetRes,
    wastageV3,
  ] = await Promise.all([
    Promise.all(orderPromises),
    safeQuery("commerce_order_items", () =>
      fetchAllPagedRows(() => client.from("commerce_order_items").select(ITEM_SELECT).eq("branch_id", branch).gte("business_date", windows.week.start).lte("business_date", end).order("business_date").order("source").order("source_order_item_id")),
    ),
    safeQuery("foodics_normalized_observations", () =>
      fetchAllPagedRows(() => client.from("foodics_normalized_observations").select(OBS_SELECT).eq("branch_id", branch).eq("is_current", true).gte("business_date", windows.week.start).lte("business_date", end).order("business_date").order("report_type").order("business_key")),
    ),
    safeQuery("commerce_reconciliation", () =>
      client.from("commerce_reconciliation").select(RECON_SELECT).eq("branch_id", branch).gte("business_date", windows.week.start).lte("business_date", end).limit(30),
    ),
    safeQuery("google_review_tracking_entries", () =>
      client.from("google_review_tracking_entries").select(REVIEW_SELECT).eq("branch_id", branch).gte("review_date", windows.week.start).lte("review_date", end).limit(500),
    ),
    safeQuery("google_review_snapshots", () =>
      client.from("google_review_snapshots").select(GOOGLE_SNAPSHOT_SELECT)
        .eq("branch_id", branch).lte("snapshot_date", end)
        .order("snapshot_date", { ascending: false }).limit(7),
    ),
    safeQuery("commerce_dataset_freshness", () =>
      client.from("commerce_dataset_freshness").select(FRESHNESS_SELECT).eq("branch_id", branch),
    ),
    safeQuery("foodics_sync_state", () =>
      client.from("foodics_sync_state").select(SYNC_SELECT).eq("branch_id", branch),
    ),
    safeQuery("inventory_movements", () =>
      fetchAllPagedRows(() => client.from("inventory_movements").select(MOVEMENT_SELECT).eq("branch_id", branch).gte("effective_at", windows.week.start).lte("effective_at", end + "T23:59:59").order("effective_at").order("id")),
    ),
    safeQuery("inventory_invoices", () =>
      client.from("inventory_invoices").select(INVOICE_SELECT).eq("branch_id", branch).limit(2000),
    ),
    safeQuery("inventory_recipes", () =>
      client.from("inventory_recipes").select(RECIPE_SELECT).eq("active", true).limit(2000),
    ),
    safeQuery("inventory_ingredients", () =>
      client.from("inventory_ingredients").select(INGREDIENT_SELECT).eq("active", true).limit(4000),
    ),
    safeQuery("get_admin_menu_calendar_rollup", () =>
      readCalendarMenuReport(client,{branchId:branch,start:windows.week.start,end}),
    ),
    safeQuery("cash_up_archive_net_sales", () => fetchAllPagedRows(() =>
      client.from("ask_nac_structured_facts")
        .select("id,branch_id,metric_key,metric_value,period_start,period_end")
        .eq("branch_id",branch).eq("report_type","cash_up").eq("metric_key","net_sales").is("archived_at",null)
        .gte("period_start",[windows.ytd.start,windows.lyYtd?.start,windows.week.start].filter(Boolean).sort()[0])
        .lte("period_start",end).order("period_start").order("id"))),
    queryDeadline(() => loadLatestWastageV3Dataset(client, branch), 8000).catch(() => null),
  ]);

  const after = assertReportAccess({ profile: readProfile(), branchId: branch, exportRequired });
  if (!after.ok) {
    return { ok: false, suppressed: true, reason: after.reason, snapshot: null };
  }

  const orders = verifiedOrders(orderReads);
  const sourceErrors = [...new Set([...orderReads, itemsRes, obsRes, reconRes, reviewRes, googleSnapshotRes, freshnessRes, syncRes, movementsRes, invoicesRes, recipesRes, ingredientsRes, menuRollupRes, cashUpNetRes].filter((res) => !res.ok).map((res) => res.label))];
  const snapshot = buildWeeklySnapshotFromSources({
    branchId: branch,
    weekEnding: end,
    sources: {
      orders,
      orderItems: itemsRes.ok ? itemsRes.data || [] : null,
      observations: obsRes.ok ? obsRes.data || [] : [],
      reconciliation: reconRes.ok
        ? enrichReconciliationRows(reconRes.data || [], orders || [])
        : [],
      reviews: reviewRes.ok ? reviewRes.data || [] : [],
      googleSnapshots: googleSnapshotRes.ok ? googleSnapshotRes.data || [] : [],
      freshness: freshnessRes.ok ? freshnessRes.data || [] : [],
      syncState: syncRes.ok ? syncRes.data || [] : [],
      movements: movementsRes.ok
        ? (movementsRes.data || []).map((row) => ({
          ...row,
          business_date: row.business_date || String(row.effective_at || row.created_at || "").slice(0, 10),
        }))
        : null,
      invoices: invoicesRes.ok ? invoicesRes.data || [] : [],
      recipes: recipesRes.ok ? recipesRes.data || [] : null,
      ingredients: ingredientsRes.ok ? ingredientsRes.data || [] : null,
      menuRollupRows: menuRollupRes.ok ? menuRollupRes.data?.rows : null,
      menuRollupReason: menuRollupRes.ok ? menuRollupRes.data?.reason : "Date-bound menu analytics could not be read.",
      cashUpNetRows:cashUpNetRes.ok ? cashUpNetRes.data : null,
      v3Wastage: wastageV3,
    },
  });

  if (sourceErrors.length) {
    const mutable = JSON.parse(JSON.stringify(snapshot));
    mutable.sourceErrors = sourceErrors;
    mutable.exceptions.push({ type: "source_read_failed", message: "Some sources could not be read. Retry; missing values are not verified zeros." });
    return { ok: true, snapshot: freezeSnapshot(mutable), sourceErrors };
  }

  return { ok: true, snapshot };
}

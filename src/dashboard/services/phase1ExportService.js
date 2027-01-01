/**
 * Phase 1 Batch 1C Excel and print exports. All outputs read the same immutable snapshot
 * and minor-unit rounding. Unavailable stays Unavailable; covered zeros stay numeric 0.
 */

import { downloadXlsxBuffer } from "../../platform/spreadsheet/excelWorkbook";
import { branchDashboardName } from "../config/branchDisplayConfig";
import { UNAVAILABLE_LABEL } from "./liveCommercialDataService";
import { OFFICIAL_NAC_KHOBAR_PNL_LINES, buildLiveFinanceDraft, buildReconciliationPanel } from "./financeCenterService";
import { addDaysIso, formatMinorSar, parseIsoDate } from "./weeklyReportingService";

function excelValue(minorOrValue) {
  if (minorOrValue === null || minorOrValue === undefined) return UNAVAILABLE_LABEL;
  return minorOrValue;
}

function sarCell(minor) {
  if (minor === null || minor === undefined) return UNAVAILABLE_LABEL;
  return minor / 100;
}

async function workbookBuffer(sheets) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NAC Hospitality OS";
  for (const sheet of sheets) {
    const ws = workbook.addWorksheet(sheet.name.slice(0, 31));
    (sheet.rows || []).forEach((row) => ws.addRow(row));
  }
  return workbook.xlsx.writeBuffer();
}

function metricRow(label, metric, field) {
  const value = metric?.[field];
  if (value === null || value === undefined) {
    return [label, metric?.incompleteLabel || UNAVAILABLE_LABEL, metric?.coverage?.label || UNAVAILABLE_LABEL];
  }
  return [label, field.endsWith("Minor") ? value / 100 : value, metric?.coverage?.label || UNAVAILABLE_LABEL];
}

export async function buildWeeklyManagementWorkbook(snapshot) {
  const week = snapshot.commercial.week;
  const dashboard = [
    ["Weekly Management Report (GM)", snapshot.branchId, snapshot.weekStart + " to " + snapshot.weekEnding],
    ["Status", snapshot.status, "publishAllowed=" + snapshot.publishAllowed],
    ["Metric", "Value", "Coverage"],
    metricRow("Week Ex-VAT Net Sales (SAR)", week, "netSalesMinor"),
    metricRow("Week VAT-Inclusive Gross (SAR)", week, "grossSalesMinor"),
    metricRow("Week 15% VAT (SAR)", week, "vatMinor"),
    metricRow("Week Guests", week, "guests"),
    metricRow("Week Checks", week, "orders"),
    ["Weighted Avg/Guest", week.avgGuestMinor == null ? UNAVAILABLE_LABEL : week.avgGuestMinor / 100, "halala-rounded"],
    ["Weighted Avg/Check", week.avgCheckMinor == null ? UNAVAILABLE_LABEL : week.avgCheckMinor / 100, "halala-rounded"],
    metricRow("MTD Net Sales (SAR)", snapshot.commercial.mtd, "netSalesMinor"),
    metricRow("YTD Net Sales (SAR)", snapshot.commercial.ytd, "netSalesMinor"),
    ["Budget Variance", UNAVAILABLE_LABEL, "Finance-approved daily budget schedule not connected"],
    ["Discounts (SAR)", week.discountMinor == null ? UNAVAILABLE_LABEL : week.discountMinor / 100, "distinct from net sales"],
    ["Voids", week.voidCount == null ? UNAVAILABLE_LABEL : week.voidCount, "not double-deducted"],
    ["Staff-tracked review count (not QR redirects)", snapshot.reviews.trackedStaffReviewCount ?? UNAVAILABLE_LABEL, snapshot.reviews.coverage?.label || UNAVAILABLE_LABEL],
    ["Menu QR sessions (calendar-date rollup)", snapshot.reception.qrScans ?? UNAVAILABLE_LABEL, snapshot.reception.coverage?.label || UNAVAILABLE_LABEL],
    ["Menu item funnel sessions (calendar-date rollup)", snapshot.reception.menuOpens ?? UNAVAILABLE_LABEL, snapshot.reception.basis || UNAVAILABLE_LABEL],
    ["Google Rating (published)", snapshot.reviews.googleRating ?? UNAVAILABLE_LABEL, snapshot.reviews.googleSnapshotDate ? "Stored snapshot as of " + snapshot.reviews.googleSnapshotDate : "No verified dated snapshot"],
    ["Total public Google reviews (not weekly additions)", snapshot.reviews.googleReviewCount ?? UNAVAILABLE_LABEL, snapshot.reviews.googleSnapshotDate ? "Stored snapshot as of " + snapshot.reviews.googleSnapshotDate : "No verified dated snapshot"],
  ];

  const data = [
    ["Section", "Label", "Value", "Provenance"],
    ["Top sellers", "", "", "foodics_normalized_observations menu_engineering"],
    ...(snapshot.sellers.top.length
      ? snapshot.sellers.top.map((item) => ["Top sellers", item.label, item.salesMinor == null ? UNAVAILABLE_LABEL : item.salesMinor / 100, "menu_engineering"])
      : [["Top sellers", UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, "menu_engineering"]]),
    ["Least sellers", "", "", "foodics_normalized_observations menu_engineering"],
    ...(snapshot.sellers.least.length
      ? snapshot.sellers.least.map((item) => ["Least sellers", item.label, item.salesMinor == null ? UNAVAILABLE_LABEL : item.salesMinor / 100, "menu_engineering"])
      : [["Least sellers", UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, "menu_engineering"]]),
    ["Creator sales", "", "", "sales_by_creator"],
    ...(snapshot.sellers.creators.length
      ? snapshot.sellers.creators.map((item) => ["Creator sales", item.label, item.salesMinor == null ? UNAVAILABLE_LABEL : item.salesMinor / 100, "sales_by_creator"])
      : [["Creator sales", UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, "sales_by_creator"]]),
  ];

  const source = [
    ["Feed", "Status"],
    ...snapshot.unmappedFeeds.map((feed) => [feed.label, feed.status]),
    ["Exceptions", snapshot.exceptions.length],
    ...snapshot.exceptions.map((ex, i) => ["Exception " + (i + 1), JSON.stringify(ex)]),
    ["Provenance commercial", JSON.stringify(snapshot.provenance.commercial)],
    ["Provenance stock", JSON.stringify(snapshot.provenance.stock)],
    ["Cash-up archive YTD covered reported net (SAR), separate source", sarCell(snapshot.cashUpEvidence?.ytd?.coveredNetMinor), snapshot.cashUpEvidence?.ytd?.coverage?.label || UNAVAILABLE_LABEL],
    ["Cash-up archive provenance", snapshot.cashUpEvidence?.source || UNAVAILABLE_LABEL],
    ["Cash-up conflicting dates excluded", snapshot.cashUpEvidence?.ytd?.conflicts?.join(", ") || (snapshot.cashUpEvidence?.ytd?.coverage?.available ? "None in covered records" : UNAVAILABLE_LABEL)],
  ];

  const trend = [
    ["Date", "Net Sales (SAR)", "Guests", "Checks"],
    ...snapshot.commercial.trend90.map((day) => [
      day.date,
      day.netSalesMinor == null ? UNAVAILABLE_LABEL : day.netSalesMinor / 100,
      day.guests == null ? UNAVAILABLE_LABEL : day.guests,
      day.orders == null ? UNAVAILABLE_LABEL : day.orders,
    ]),
  ];

  return workbookBuffer([
    { name: "Dashboard", rows: dashboard },
    { name: "Data", rows: data },
    { name: "Source", rows: source },
    { name: "90 Days", rows: trend },
  ]);
}

export const BOH_WORKBOOK_FILENAME = "NAC BOH WASTAGE-TRANSFER- STAFF MEAL REPORT.xlsx";
export const BAR_WORKBOOK_FILENAME = "NAC BAR WASTAGE REPORT.xlsx";

export const BOH_SHEET_NAMES = Object.freeze([
  "BOH Menu - WASTE",
  "BOH Production - WASTE",
  "BOH Raw Materials - Waste",
  "BOH Production - Transfer",
  "BOH Raw Materials - Transfer",
  "Staff Food",
]);

export const BAR_SHEET_NAMES = Object.freeze([
  "BAR Products-waste",
  "BAR Production-waste",
  "Raw Materials-waste",
  "BAR Production-Transfer",
  "Raw Materials-Transfer",
]);

function colLetter(index) {
  let n = index;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function blankIfNull(value) {
  return value === null || value === undefined ? null : value;
}

async function createWorkbook() {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NAC Hospitality OS";
  return workbook;
}

const JOHN_REPORT_MAX_DAYS = 7;

export function isJohnReportDateRange(start, end) {
  return Boolean(start && end && parseIsoDate(start) === start && parseIsoDate(end) === end &&
    start <= end && end <= addDaysIso(start, JOHN_REPORT_MAX_DAYS - 1));
}

function checkedJohnDays(stock) {
  const days = stock?.days;
  if (!Array.isArray(days) || days.length < 1 || days.length > JOHN_REPORT_MAX_DAYS ||
    !isJohnReportDateRange(days[0], days[days.length - 1]) ||
    days.some((date, index) => date !== addDaysIso(days[0], index)) ||
    (stock.weekStart != null && stock.weekStart !== days[0]) ||
    (stock.weekEnding != null && stock.weekEnding !== days[days.length - 1])) {
    throw new Error("John's official report requires 1–7 consecutive dates.");
  }
  return days;
}

function applyWasteSheet(workbook, { name, headers, mergeRange, mergeLabel, days, rows, totalCol, dayStartCol, reasonCol }) {
  const ws = workbook.addWorksheet(name);
  ws.mergeCells(mergeRange);
  ws.getCell(mergeRange.split(":")[0]).value = mergeLabel;
  headers.forEach((header, idx) => {
    ws.getRow(2).getCell(idx + 1).value = header;
  });
  // John's seven day positions and Reason column stay fixed even for a
  // partial week (e.g. Sunday–Wednesday when inventory closes early).
  for (let idx = 0; idx < JOHN_REPORT_MAX_DAYS; idx += 1) {
    ws.getRow(2).getCell(dayStartCol + idx).value = days[idx] ?? null;
  }
  ws.getRow(2).getCell(reasonCol).value = "Reason";
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: 2 }];
  rows.forEach((row, idx) => {
    const r = idx + 3;
    ws.getRow(r).getCell(1).value = row.item || "";
    ws.getRow(r).getCell(2).value = row.sku || "";
    // Only BAR Products-Waste lacks the source-unit column. Do not infer
    // that layout from header length, which differs for partial weeks.
    if (dayStartCol === 5) ws.getRow(r).getCell(3).value = row.unit || "";
    for (let idx = 0; idx < JOHN_REPORT_MAX_DAYS; idx += 1) {
      const day = days[idx];
      ws.getRow(r).getCell(dayStartCol + idx).value = day ? blankIfNull(row.days[day]) : null;
    }
    ws.getRow(r).getCell(reasonCol).value = row.reason || "";
    const start = colLetter(dayStartCol);
    const end = colLetter(dayStartCol + JOHN_REPORT_MAX_DAYS - 1);
    ws.getRow(r).getCell(totalCol).value = { formula: `SUM(${start}${r}:${end}${r})` };
  });
  return ws;
}

function applyTransferSheet(workbook, { name, headers, mergeLabel, days, rows }) {
  const ws = workbook.addWorksheet(name);
  ws.mergeCells("E1:R1");
  ws.getCell("E1").value = mergeLabel;
  headers.forEach((header, idx) => {
    ws.getRow(2).getCell(idx + 1).value = header;
  });
  for (let idx = 0; idx < JOHN_REPORT_MAX_DAYS; idx += 1) {
    const day = days[idx];
    const qtyCol = 5 + idx * 2;
    ws.getRow(2).getCell(qtyCol).value = day ?? null;
    ws.getRow(2).getCell(qtyCol + 1).value = day ? "Transfer to" : null;
  }
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: 2 }];
  rows.forEach((row, idx) => {
    const r = idx + 3;
    ws.getRow(r).getCell(1).value = row.item || "";
    ws.getRow(r).getCell(2).value = row.sku || "";
    ws.getRow(r).getCell(3).value = row.unit || "";
    days.forEach((day, dayIdx) => {
      const qtyCol = 5 + dayIdx * 2;
      ws.getRow(r).getCell(qtyCol).value = blankIfNull(row.days[day]);
      ws.getRow(r).getCell(qtyCol + 1).value = row.destinationsByDay?.[day] || "";
    });
    ws.getRow(r).getCell(4).value = { formula: `SUM(E${r}:R${r})` };
  });
  return ws;
}

function staffFoodExportQtyPrice(row) {
  const unit = String(row.unit || "").trim().toLowerCase();
  let qty = row.qty;
  let unitPrice = row.unitPrice;
  if ((unit === "gram" || unit === "gm" || unit === "g") && qty != null) {
    qty = qty / 1000;
    if (unitPrice != null) unitPrice = unitPrice * 1000;
  } else if ((unit === "millilitre" || unit === "ml") && qty != null) {
    qty = qty / 1000;
    if (unitPrice != null) unitPrice = unitPrice * 1000;
  }
  return { qty, unitPrice };
}

function applyStaffFoodSheet(workbook, rows) {
  const ws = workbook.addWorksheet("Staff Food");
  ["Item", "SKU", "Unit Price", "Qty (kg/L)", "Cost"].forEach((header, idx) => {
    ws.getRow(1).getCell(idx + 1).value = header;
  });
  rows.forEach((row, idx) => {
    const r = idx + 2;
    const exported = staffFoodExportQtyPrice(row);
    ws.getRow(r).getCell(1).value = row.item || "";
    ws.getRow(r).getCell(2).value = row.sku || "";
    ws.getRow(r).getCell(3).value = exported.unitPrice == null ? null : exported.unitPrice;
    ws.getRow(r).getCell(4).value = exported.qty == null || exported.qty === 0 ? null : exported.qty;
    if (exported.unitPrice == null || exported.qty == null || exported.qty === 0) {
      ws.getRow(r).getCell(5).value = null;
    } else {
      ws.getRow(r).getCell(5).value = { formula: `IF(D${r}="","",IF(C${r}="","",D${r}*C${r}))` };
    }
  });
  if (rows.length) {
    const totalRow = rows.length + 2;
    ws.getRow(totalRow).getCell(1).value = "Known cost (partial)";
    ws.getRow(totalRow).getCell(5).value = { formula: `SUM(E2:E${rows.length + 1})` };
  }
  return ws;
}

export async function buildBohWeeklyWorkbook(snapshot) {
  const days = checkedJohnDays(snapshot?.stock);
  const workbook = await createWorkbook();
  const john = snapshot.stock.john;
  applyWasteSheet(workbook, {
    name: "BOH Menu - WASTE",
    headers: ["inventory_item_name", "inventory_item_sku", "Category", "Total Qty"],
    mergeRange: "E1:K1",
    mergeLabel: "DATE",
    days,
    rows: john.boh_menu_waste,
    totalCol: 4,
    dayStartCol: 5,
    reasonCol: 12,
  });
  applyWasteSheet(workbook, {
    name: "BOH Production - WASTE",
    headers: ["inventory_item_name", "inventory_item_sku", "Category", "Total Qty"],
    mergeRange: "E1:K1",
    mergeLabel: "DATE",
    days,
    rows: john.boh_production_waste,
    totalCol: 4,
    dayStartCol: 5,
    reasonCol: 12,
  });
  applyWasteSheet(workbook, {
    name: "BOH Raw Materials - Waste",
    headers: ["inventory_item_name", "SKU", "unit", "Total Qty"],
    mergeRange: "E1:K1",
    mergeLabel: "DATE",
    days,
    rows: john.boh_raw_waste,
    totalCol: 4,
    dayStartCol: 5,
    reasonCol: 12,
  });
  applyTransferSheet(workbook, {
    name: "BOH Production - Transfer",
    headers: ["inventory_item_name", "inventory_item_sku", "Category", "Total Qty"],
    mergeLabel: "Date",
    days,
    rows: john.boh_production_transfer,
  });
  applyTransferSheet(workbook, {
    name: "BOH Raw Materials - Transfer",
    headers: ["inventory_item_name", "SKU", "unit", "Total Qty"],
    mergeLabel: "Date",
    days,
    rows: john.boh_raw_transfer,
  });
  applyStaffFoodSheet(workbook, john.boh_staff_food);
  return workbook.xlsx.writeBuffer();
}

export async function buildBarWeeklyWorkbook(snapshot) {
  const days = checkedJohnDays(snapshot?.stock);
  const workbook = await createWorkbook();
  const john = snapshot.stock.john;
  applyWasteSheet(workbook, {
    name: "BAR Products-waste",
    headers: ["Product Name", "SKU", "Total Qty"],
    mergeRange: "D1:J1",
    mergeLabel: "Date",
    days,
    rows: john.bar_products_waste,
    totalCol: 3,
    dayStartCol: 4,
    reasonCol: 11,
  });
  applyWasteSheet(workbook, {
    name: "BAR Production-waste",
    headers: ["Product Name", "SKU", "ingredient_unit", "Total Qty"],
    mergeRange: "E1:K1",
    mergeLabel: "Date",
    days,
    rows: john.bar_production_waste,
    totalCol: 4,
    dayStartCol: 5,
    reasonCol: 12,
  });
  applyWasteSheet(workbook, {
    name: "Raw Materials-waste",
    headers: ["inventory_item_name", "inventory_item_sku", "unit", "Total Qty"],
    mergeRange: "E1:K1",
    mergeLabel: "DATE",
    days,
    rows: john.bar_raw_waste,
    totalCol: 4,
    dayStartCol: 5,
    reasonCol: 12,
  });
  applyTransferSheet(workbook, {
    name: "BAR Production-Transfer",
    headers: ["Product Name", "SKU", "ingredient_unit", "Total Qty"],
    mergeLabel: "Date",
    days,
    rows: john.bar_production_transfer,
  });
  applyTransferSheet(workbook, {
    name: "Raw Materials-Transfer",
    headers: ["inventory_item_name", "inventory_item_sku", "unit", "Total Qty"],
    mergeLabel: "DATE",
    days,
    rows: john.bar_raw_transfer,
  });
  return workbook.xlsx.writeBuffer();
}

export async function buildJohnDepartmentWorkbooks(snapshot) {
  const [boh, bar] = await Promise.all([buildBohWeeklyWorkbook(snapshot), buildBarWeeklyWorkbook(snapshot)]);
  return { boh, bar };
}

export async function buildFinancePnlWorkbook(snapshot, financeDraft = buildLiveFinanceDraft(snapshot), reconPanel = null) {
  const pnlRows = [
    [branchDashboardName(snapshot.branchId) + " Income Statement", "Khobar template · Rows 9-136", "Draft requires review"],
    ["Connected revenue (Ex-VAT, not posted P&L)", snapshot.weekStart + " to " + snapshot.weekEnding, financeDraft.supplementaryConnectedRevenue.note],
    ...financeDraft.connectedRevenuePeriods.map((period) => [period.label, sarCell(period.netSalesMinor), period.coverageLabel, period.partialMinor == null ? "" : "Partial only: " + formatMinorSar(period.partialMinor) + " · " + period.partialLabel]),
    [],
    [],
    ["Row", "Label", "Sign", "MTD Actual", "MTD Budget", "YTD Actual", "YTD Budget", "Prior Year", "Mapping Status", "Provenance"],
  ];
  while (pnlRows.length < 8) pnlRows.push([]);
  for (const line of financeDraft.lines) {
    pnlRows.push([
      line.row,
      line.label,
      line.signConvention,
      line.mtdActual == null ? UNAVAILABLE_LABEL : line.mtdActual / 100,
      line.mtdBudget == null ? UNAVAILABLE_LABEL : line.mtdBudget / 100,
      line.ytdActual == null ? UNAVAILABLE_LABEL : line.ytdActual / 100,
      line.ytdBudget == null ? UNAVAILABLE_LABEL : line.ytdBudget / 100,
      line.priorYear == null ? UNAVAILABLE_LABEL : line.priorYear / 100,
      line.mappingStatus,
      line.provenance?.source || "unmapped",
    ]);
  }

  const recon = reconPanel || buildReconciliationPanel({
    rows: snapshot.reconciliation.rows,
    weekDates: snapshot.windows.week.dates,
  });
  const reconRows = [
    ["Reconciliation & Provenance"],
    ["Covered days", recon.coveredDays, "Expected", recon.expectedDays],
    ["Signed delta", recon.signedDeltaMinor == null ? UNAVAILABLE_LABEL : recon.signedDeltaMinor / 100],
    ["Abs variance %", recon.absVariancePct == null ? UNAVAILABLE_LABEL : recon.absVariancePct],
    ["Threshold", recon.thresholdPct == null ? "blank / informational" : recon.thresholdPct],
    ["Note", recon.thresholdNote],
    ["Commercial provenance", JSON.stringify(snapshot.provenance.commercial)],
    ["YTD cash-up covered reported net (separate from P&L and commercial totals)", sarCell(snapshot.cashUpEvidence?.ytd?.coveredNetMinor), snapshot.cashUpEvidence?.ytd?.coverage?.label || UNAVAILABLE_LABEL],
    ["Cash-up archive basis", snapshot.cashUpEvidence?.source || UNAVAILABLE_LABEL],
  ];

  return workbookBuffer([
    { name: snapshot.branchId === "khobar" ? "NAC-Khobar P&L (128 Lines)" : "P&L (Khobar template)", rows: pnlRows },
    { name: "Reconciliation & Provenance", rows: reconRows },
  ]);
}

export async function downloadPhase1Workbook(buffer, filename) {
  downloadXlsxBuffer(buffer, filename);
}

function facts(id, title, rows, notice) {
  return { id, title, columns: ["Field", "Value"], rows, notice };
}

export function weeklyManagementPrintJob(snapshot) {
  const week = snapshot.commercial.week;
  return {
    title: branchDashboardName(snapshot.branchId) + " · Weekly Management Report",
    context: snapshot.weekStart + " to " + snapshot.weekEnding + " · " + snapshot.status,
    notice: "Draft snapshot · Read-only · Missing values are Unavailable, never 0.",
    sections: [
      facts("week-kpis", "Selected Week", [
        ["Ex-VAT Net Sales", week.netSalesMinor == null ? week.incompleteLabel || UNAVAILABLE_LABEL : formatMinorSar(week.netSalesMinor)],
        ["VAT-Inclusive Gross", week.grossSalesMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(week.grossSalesMinor)],
        ["15% VAT", week.vatMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(week.vatMinor)],
        ["Open orders excluded", week.openOrders == null ? UNAVAILABLE_LABEL : String(week.openOrders)],
        ["Guests", week.guests == null ? UNAVAILABLE_LABEL : String(week.guests)],
        ["Checks", week.orders == null ? UNAVAILABLE_LABEL : String(week.orders)],
        ["Avg/Guest", formatMinorSar(week.avgGuestMinor)],
        ["Avg/Check", formatMinorSar(week.avgCheckMinor)],
        ["Coverage", week.coverage.label],
        ["Budget Variance", UNAVAILABLE_LABEL],
      ]),
      facts("reception-activity", "Reception activity · selected dates", [
        ["Menu QR sessions", snapshot.reception.qrScans ?? UNAVAILABLE_LABEL],
        ["Menu item funnel sessions", snapshot.reception.menuOpens ?? UNAVAILABLE_LABEL],
        ["Calendar-date coverage", snapshot.reception.coverage?.label || UNAVAILABLE_LABEL],
        ["Staff-tracked review count (not redirects)", snapshot.reviews.trackedStaffReviewCount ?? UNAVAILABLE_LABEL],
      ], snapshot.reception.basis),
      facts("google-reputation", "Published Google reputation", [
        ["Rating", snapshot.reviews.googleRating == null ? UNAVAILABLE_LABEL : String(snapshot.reviews.googleRating)],
        ["Total public reviews", snapshot.reviews.googleReviewCount == null ? UNAVAILABLE_LABEL : String(snapshot.reviews.googleReviewCount)],
        ["Stored snapshot date", snapshot.reviews.googleSnapshotDate || UNAVAILABLE_LABEL],
      ], "Point-in-time Google snapshot, not the number of reviews added during this week."),
      {
        id: "exceptions",
        title: "Exceptions Register",
        columns: ["Type", "Detail"],
        rows: snapshot.exceptions.length
          ? snapshot.exceptions.map((ex) => [ex.type, JSON.stringify(ex)])
          : [["none", "No exceptions recorded"]],
      },
    ],
  };
}

export function departmentalPrintJob(snapshot, deptId = "gm") {
  const pack = snapshot.departmental[deptId] || snapshot.departmental.gm;
  return {
    title: branchDashboardName(snapshot.branchId) + " · " + pack.title + " Departmental Pack",
    context: ["boh", "bar"].includes(deptId)
      ? snapshot.stock.weekStart + " to " + snapshot.stock.weekEnding
      : snapshot.weekStart + " to " + snapshot.weekEnding,
    notice: snapshot.departmental.notice,
    sections: [
      facts("dept", pack.title, Object.entries(pack).filter(([k]) => k !== "title").map(([k, v]) => [k, v == null ? UNAVAILABLE_LABEL : typeof v === "object" ? JSON.stringify(v) : String(v)])),
    ],
  };
}

function johnWastePrintSection(id, title, rows, days, { includeUnit = true } = {}) {
  const columns = includeUnit
    ? ["Item", "SKU", "Unit", ...days, "Reason"]
    : ["Item", "SKU", ...days, "Reason"];
  return {
    id,
    title,
    notice: rows.length ? rows.length + " verified rows" : snapshotCoverageNotice(rows),
    columns,
    rows: rows.length
      ? rows.map((row) =>
          includeUnit
            ? [row.item, row.sku || "", row.unit || "", ...days.map((d) => (row.days[d] == null ? "" : row.days[d])), row.reason || ""]
            : [row.item, row.sku || "", ...days.map((d) => (row.days[d] == null ? "" : row.days[d])), row.reason || ""],
        )
      : [["", "", ...(includeUnit ? [""] : []), ...days.map(() => ""), "No verified entries"]],
  };
}

function snapshotCoverageNotice(rows) {
  return rows.length ? rows.length + " verified rows" : "No verified entries for this week";
}

export function bohWeeklyPrintJob(snapshot) {
  const days = checkedJohnDays(snapshot?.stock);
  const john = snapshot.stock.john;
  return {
    title: branchDashboardName(snapshot.branchId) + " · BOH Weekly Report",
    context: "Department dates · " + snapshot.stock.weekStart + " to " + snapshot.stock.weekEnding,
    notice: "Official BOH workbook draft · " + snapshot.stock.coverageLabel + " · Unmapped departments stay in exceptions.",
    landscape: true,
    sections: [
      johnWastePrintSection("boh-menu-waste", "BOH Menu - WASTE", john.boh_menu_waste, days),
      johnWastePrintSection("boh-production-waste", "BOH Production - WASTE", john.boh_production_waste, days),
      johnWastePrintSection("boh-raw-waste", "BOH Raw Materials - Waste", john.boh_raw_waste, days),
      johnWastePrintSection("boh-production-transfer", "BOH Production - Transfer", john.boh_production_transfer, days),
      johnWastePrintSection("boh-raw-transfer", "BOH Raw Materials - Transfer", john.boh_raw_transfer, days),
      {
        id: "staff-food",
        title: "Staff Food",
        columns: ["Item", "SKU", "Unit Price", "Qty (kg/L)", "Cost"],
        rows: john.boh_staff_food.length
          ? john.boh_staff_food.map((row) => [
              row.item,
              row.sku || "",
              row.unitPrice == null ? UNAVAILABLE_LABEL : row.unitPrice,
              row.qty,
              row.unitPrice == null ? UNAVAILABLE_LABEL : row.qty * row.unitPrice,
            ])
          : [["", "", UNAVAILABLE_LABEL, "", UNAVAILABLE_LABEL]],
      },
    ],
  };
}

export function barWeeklyPrintJob(snapshot) {
  const days = checkedJohnDays(snapshot?.stock);
  const john = snapshot.stock.john;
  return {
    title: branchDashboardName(snapshot.branchId) + " · Bar Weekly Report",
    context: "Department dates · " + snapshot.stock.weekStart + " to " + snapshot.stock.weekEnding,
    notice: "Official Bar workbook draft · " + snapshot.stock.coverageLabel + " · Unmapped departments stay in exceptions.",
    landscape: true,
    sections: [
      johnWastePrintSection("bar-products-waste", "BAR Products-waste", john.bar_products_waste, days, { includeUnit: false }),
      johnWastePrintSection("bar-production-waste", "BAR Production-waste", john.bar_production_waste, days),
      johnWastePrintSection("bar-raw-waste", "Raw Materials-waste", john.bar_raw_waste, days),
      johnWastePrintSection("bar-production-transfer", "BAR Production-Transfer", john.bar_production_transfer, days),
      johnWastePrintSection("bar-raw-transfer", "Raw Materials-Transfer", john.bar_raw_transfer, days),
    ],
  };
}

export function financePnlPrintJob(snapshot, financeDraft = buildLiveFinanceDraft(snapshot), reconPanel = null) {
  const recon = reconPanel || buildReconciliationPanel({
    rows: snapshot.reconciliation.rows,
    weekDates: snapshot.windows.week.dates,
  });
  return {
    title: branchDashboardName(snapshot.branchId) + " · Finance Center P&L",
    context: snapshot.weekStart + " to " + snapshot.weekEnding + " · Khobar 128-line template · draft only",
    notice: "Gross Profit, EBITDA, and Net Profit/(Loss) stay Unavailable until Finance signoff. Connected revenue is supplementary only.",
    sections: [
      facts("revenue-supp", "Connected revenue · Ex-VAT", [
        ...financeDraft.connectedRevenuePeriods.map((period) => [period.label, formatMinorSar(period.netSalesMinor) + " · " + period.coverageLabel]),
        ["Gross Profit", UNAVAILABLE_LABEL],
        ["EBITDA", UNAVAILABLE_LABEL],
        ["Net Profit/(Loss)", UNAVAILABLE_LABEL],
      ], financeDraft.supplementaryConnectedRevenue.note),
      {
        id: "pnl-lines",
        title: "Official P&L lines",
        columns: ["Row", "Label", "MTD Actual", "Mapping"],
        rows: financeDraft.lines.map((line) => [line.row, line.label, line.displayActual, line.mappingStatus]),
      },
      facts("recon", "Cash-Up vs Foodics", [
        ["Covered days", recon.coveredDays + "/" + recon.expectedDays],
        ["Signed delta", recon.displayDelta || UNAVAILABLE_LABEL],
        ["Abs variance", recon.displayVariance || UNAVAILABLE_LABEL],
        ["Threshold", recon.thresholdPct == null ? "blank / informational" : String(recon.thresholdPct)],
      ], recon.thresholdNote),
    ],
  };
}

export { excelValue, sarCell, OFFICIAL_NAC_KHOBAR_PNL_LINES };

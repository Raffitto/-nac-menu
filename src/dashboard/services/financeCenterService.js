/**
 * Official NAC Khobar 128-line Income Statement (rows 9–136) and read-only reconciliation.
 * Live mode never infers Gross Profit, EBITDA, or Net Profit from revenue alone.
 */

import { UNAVAILABLE_LABEL, toFiniteNumber } from "./liveCommercialDataService";
import { formatMinorSar, toHalalas } from "./weeklyReportingService";

export const PNL_TOLERANCE_MINOR = 5;
export const HISTORICAL_VARIANCE_NOTE =
  "Historical 0.539% is an observed average, not an approved pass/fail tolerance.";

const line = (row, label, group, kind = "line") =>
  Object.freeze({
    row,
    label,
    group,
    kind,
    signConvention: "signed",
  });

export const OFFICIAL_NAC_KHOBAR_PNL_LINES = Object.freeze([
  line(9, "Cash Sales", "Revenue"),
  line(10, "Credit Card Sales", "Revenue"),
  line(11, "Credit Sales", "Revenue"),
  line(12, "Franchise Income", "Revenue"),
  line(13, "Royalty Income", "Revenue"),
  line(14, "Adjustments", "Revenue"),
  line(15, "Management Income", "Revenue"),
  line(16, "Sales", "Revenue"),
  line(17, "Total Revenue", "Revenue", "subtotal"),
  line(18, "Cost Of Sales Food", "Cost Of Sales"),
  line(19, "Cost Of Sales - Direct Packaging", "Cost Of Sales"),
  line(20, "Other Direct Cost", "Cost Of Sales"),
  line(21, "Staff Meals", "Cost Of Sales"),
  line(22, "Total Cost Of Sales", "Cost Of Sales", "subtotal"),
  line(23, "Gross Profit", "Gross Profit", "total"),
  line(24, "Salary", "Staff Costs"),
  line(25, "Housing Allowance", "Staff Costs"),
  line(26, "Leave Salary", "Staff Costs"),
  line(27, "Air Ticket", "Staff Costs"),
  line(28, "Gratuity", "Staff Costs"),
  line(29, "Food Allowance", "Staff Costs"),
  line(30, "Staff Training", "Staff Costs"),
  line(31, "Staff Rent", "Staff Costs"),
  line(32, "Electricity", "Staff Costs"),
  line(33, "Service Charges Expenses", "Staff Costs"),
  line(34, "Incentives Exps", "Staff Costs"),
  line(35, "Insurance Exps", "Staff Costs"),
  line(36, "Parking Allowance", "Staff Costs"),
  line(37, "Gosi Expense", "Staff Costs"),
  line(38, "Staff Medical", "Staff Costs"),
  line(39, "Temporary Labor", "Staff Costs"),
  line(40, "Overtime", "Staff Costs"),
  line(41, "Ajeer", "Staff Costs"),
  line(42, "Other Allowances", "Staff Costs"),
  line(43, "Transportation Allowance", "Staff Costs"),
  line(44, "Resident Visa Expenses", "Staff Costs"),
  line(45, "Total Staff Costs", "Staff Costs", "subtotal"),
  line(46, "Outlet Rent", "Occupancy Costs"),
  line(47, "Percentage Rent", "Occupancy Costs"),
  line(48, "Warehouse Rent", "Occupancy Costs"),
  line(49, "Total Occupancy Costs", "Occupancy Costs", "subtotal"),
  line(50, "Disposables", "Other Direct Costs"),
  line(51, "Cleaning & Accessories", "Other Direct Costs"),
  line(52, "Gas & Coal Charges", "Other Direct Costs"),
  line(53, "Fee For Reservation Services", "Other Direct Costs"),
  line(54, "Consumeables", "Other Direct Costs"),
  line(55, "Other Direct Costs", "Other Direct Costs", "subtotal"),
  line(56, "Elect & Water Chgs", "Utilities"),
  line(57, "Telephone", "Utilities"),
  line(58, "Office Printing & Stationary", "Utilities"),
  line(59, "Chiller Charges", "Utilities"),
  line(60, "Total Utilities", "Utilities", "subtotal"),
  line(61, "Repair & Maintenance For Kitchen Equipments", "Maintenance Expenses"),
  line(62, "Repair & Maintenance Furniture & Fixtures", "Maintenance Expenses"),
  line(63, "Repair & Maintenance It", "Maintenance Expenses"),
  line(64, "Vehicle Repair & Maint", "Maintenance Expenses"),
  line(65, "Vehicle Hire Charges", "Maintenance Expenses"),
  line(66, "Outlet Maintenance", "Maintenance Expenses"),
  line(67, "Maintenance Contracts", "Maintenance Expenses"),
  line(68, "Computer & Printer Maintenance Expense", "Maintenance Expenses"),
  line(69, "Other Maint", "Maintenance Expenses"),
  line(70, "Supplies & Material", "Maintenance Expenses"),
  line(71, "Total Maintenance Expenses", "Maintenance Expenses", "subtotal"),
  line(72, "Staff Travel", "General & Admin Expenses"),
  line(73, "Conveyance", "General & Admin Expenses"),
  line(74, "Fuel & Oil", "General & Admin Expenses"),
  line(75, "Trade License Fee", "General & Admin Expenses"),
  line(76, "Audit Fee", "General & Admin Expenses"),
  line(77, "Legal & Professional Fees", "General & Admin Expenses"),
  line(78, "Fines & Penalties", "General & Admin Expenses"),
  line(79, "Uniforms", "General & Admin Expenses"),
  line(80, "Laundry Expense", "General & Admin Expenses"),
  line(81, "Flower Expense", "General & Admin Expenses"),
  line(82, "General Expenses", "General & Admin Expenses"),
  line(83, "Non Food Expenses", "General & Admin Expenses"),
  line(84, "Salik", "General & Admin Expenses"),
  line(85, "Recruitment Costs", "General & Admin Expenses"),
  line(86, "Custom & Freight Charges", "General & Admin Expenses"),
  line(87, "Office Supplies", "General & Admin Expenses"),
  line(88, "Courier Charges", "General & Admin Expenses"),
  line(89, "Realty Commission", "General & Admin Expenses"),
  line(90, "Staff Relocation Exp.", "General & Admin Expenses"),
  line(91, "Hotel Accommodation", "General & Admin Expenses"),
  line(92, "Per Diem", "General & Admin Expenses"),
  line(93, "Staff Welfare", "General & Admin Expenses"),
  line(94, "Late Opening Penalty", "General & Admin Expenses"),
  line(95, "Business Development Expense", "General & Admin Expenses"),
  line(96, "Entertainment", "General & Admin Expenses"),
  line(97, "Outlet Insurance", "General & Admin Expenses"),
  line(98, "Satellite Subscription", "General & Admin Expenses"),
  line(99, "Storage, Handling, Transpo Charges", "General & Admin Expenses"),
  line(100, "Management Fee", "General & Admin Expenses"),
  line(101, "Franchise Fee", "General & Admin Expenses"),
  line(102, "Duty & Taxes", "General & Admin Expenses"),
  line(103, "Charity & Donation", "General & Admin Expenses"),
  line(104, "Govt Services Fee", "General & Admin Expenses"),
  line(105, "Zakat Expense", "General & Admin Expenses"),
  line(106, "Software License Fee", "General & Admin Expenses"),
  line(107, "Plumbing & Sanitation", "General & Admin Expenses"),
  line(108, "Total General & Admin Expenses", "General & Admin Expenses", "subtotal"),
  line(109, "Advertisement", "Selling & Marketing"),
  line(110, "Service Recovery", "Selling & Marketing"),
  line(111, "Food Tasting Exp.", "Selling & Marketing"),
  line(112, "Menu Card Material", "Selling & Marketing"),
  line(113, "Sales Promotion", "Selling & Marketing"),
  line(114, "Mystery Shopping/Market Survey", "Selling & Marketing"),
  line(115, "Entertainer Voucher", "Selling & Marketing"),
  line(116, "Seasonal Gift Voucher", "Selling & Marketing"),
  line(117, "Marketing Expenses", "Selling & Marketing"),
  line(118, "Marketing Consultants", "Selling & Marketing"),
  line(119, "Total Selling & Marketing", "Selling & Marketing", "subtotal"),
  line(120, "Total Royalty Fee", "Royalty", "total"),
  line(121, "Bank Charges", "Financial Charges"),
  line(122, "Commission Charges On Credit Card Sales", "Financial Charges"),
  line(123, "Loan Interest", "Financial Charges"),
  line(124, "Total Financial Charges", "Financial Charges", "subtotal"),
  line(125, "Corporate Allocation", "Corporate Allocation", "total"),
  line(126, "Ebitda", "EBITDA", "total"),
  line(127, "Depreciation", "Depreciation & Amortization"),
  line(128, "Amortization", "Depreciation & Amortization"),
  line(129, "Amortising Deferred Lease Payment", "Depreciation & Amortization"),
  line(130, "Total Depreciation & Amortization", "Depreciation & Amortization", "subtotal"),
  line(131, "Outlet Closing Expense", "Below EBITDA"),
  line(132, "Other income", "Below EBITDA"),
  line(133, "Pre-Operating Expense", "Below EBITDA"),
  line(134, "Gain/Loss On Disposal", "Below EBITDA"),
  line(135, "Exchange Rate Loss/Gain", "Below EBITDA"),
  line(136, "Net Profit/(Loss)", "Net Profit", "total"),
]);

export const PNL_SUBTOTAL_CHECKS = Object.freeze([
  { row: 17, kind: "sum", from: 9, to: 16 },
  { row: 22, kind: "sum", from: 18, to: 21 },
  { row: 23, kind: "add", rows: [17, 22] },
  { row: 45, kind: "sum", from: 24, to: 44 },
  { row: 49, kind: "sum", from: 46, to: 48 },
  { row: 55, kind: "sum", from: 50, to: 54 },
  { row: 60, kind: "sum", from: 56, to: 59 },
  { row: 71, kind: "sum", from: 61, to: 70 },
  { row: 108, kind: "sum", from: 72, to: 107 },
  { row: 119, kind: "sum", from: 109, to: 118 },
  { row: 124, kind: "sum", from: 121, to: 123 },
  { row: 126, kind: "add", rows: [23, 45, 49, 55, 60, 71, 108, 119, 120, 124, 125] },
  { row: 130, kind: "sum", from: 127, to: 129 },
  { row: 136, kind: "add", rows: [126, 130, 131, 132, 133, 134, 135] },
]);

export const PNL_AMOUNT_COLUMNS = Object.freeze(["E", "G", "M", "O"]);

export function officialPnlLineCount() {
  return OFFICIAL_NAC_KHOBAR_PNL_LINES.length;
}

function emptyAmounts() {
  return { mtdActual: null, mtdBudget: null, ytdActual: null, ytdBudget: null, priorYear: null };
}

export function financeWeekRevenue(weeklySnapshot) {
  const week = weeklySnapshot?.commercial?.week || null;
  return {
    netSalesMinor: week?.netSalesMinor ?? null,
    grossSalesMinor: week?.grossSalesMinor ?? null,
    vatMinor: week?.vatMinor ?? null,
    discountMinor: week?.discountMinor ?? null,
  };
}

export function financeConnectedRevenuePeriods(weeklySnapshot) {
  const commercial = weeklySnapshot?.commercial || {};
  const periods = [
    ["week", "Selected week net sales"],
    ["mtd", "Month-to-date net sales"],
    ["ytd", "Year-to-date net sales"],
    ["lyMtd", "Prior-year matched MTD net sales"],
  ];
  return periods.map(([key, label]) => {
    const metric = commercial[key];
    return {
      key, label,
      netSalesMinor: metric?.netSalesMinor ?? null,
      coverageLabel: metric?.coverage?.label || UNAVAILABLE_LABEL,
      partialMinor: metric?.partial?.netSalesMinor ?? null,
      partialLabel: metric?.partial?.label || null,
    };
  });
}

export function buildLiveFinanceDraft(weeklySnapshot) {
  const weekRevenue = financeWeekRevenue(weeklySnapshot);
  const connectedRevenueMinor = weekRevenue.netSalesMinor;
  const lines = OFFICIAL_NAC_KHOBAR_PNL_LINES.map((def) => ({
    ...def,
    ...emptyAmounts(),
    mappingStatus: "Pending Finance feed / signoff",
    provenance: {
      source: "unmapped",
      basisStatus: "proposed_pending_finance_signoff",
    },
    displayActual: UNAVAILABLE_LABEL,
  }));

  return {
    status: "draft_requires_review",
    publishAllowed: false,
    branchId: weeklySnapshot?.branchId || "khobar",
    lines,
    connectedRevenuePeriods: financeConnectedRevenuePeriods(weeklySnapshot),
    supplementaryConnectedRevenue: {
      label: "Selected week connected revenue · Ex-VAT Net",
      netSalesMinor: connectedRevenueMinor,
      grossSalesMinor: weekRevenue.grossSalesMinor,
      vatMinor: weekRevenue.vatMinor,
      display: formatMinorSar(connectedRevenueMinor),
      note: "Primary connected revenue is Ex-VAT Net Sales from completed orders (net_sales / 1.15). VAT-inclusive gross and 15% VAT stay in the audit breakdown. Tender splits, Gross Profit, EBITDA, and Net Profit/(Loss) are not inferred from revenue alone.",
    },
    inferredProfit: {
      grossProfit: null,
      ebitda: null,
      netProfit: null,
    },
  };
}

function cellMinor(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object" && value.result != null) return toHalalas(value.result);
  return toHalalas(value);
}

function nearlyEqual(a, b, tolerance = PNL_TOLERANCE_MINOR) {
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= tolerance;
}

function recomputeCheck(valuesByRow, check) {
  if (check.kind === "sum") {
    let sum = 0;
    for (let row = check.from; row <= check.to; row += 1) {
      const v = valuesByRow.get(row);
      if (v === null || v === undefined) return null;
      sum += v;
    }
    return sum;
  }
  let sum = 0;
  for (const row of check.rows) {
    const v = valuesByRow.get(row);
    if (v === null || v === undefined) return null;
    sum += v;
  }
  return sum;
}

export function verifyPnlSubtotals(valuesByColumn, { tolerance = PNL_TOLERANCE_MINOR } = {}) {
  const checks = [];
  for (const column of PNL_AMOUNT_COLUMNS) {
    const valuesByRow = valuesByColumn[column] || new Map();
    for (const check of PNL_SUBTOTAL_CHECKS) {
      const reported = valuesByRow.get(check.row) ?? null;
      const recomputed = recomputeCheck(valuesByRow, check);
      const ok = reported !== null && recomputed !== null && nearlyEqual(reported, recomputed, tolerance);
      checks.push({
        column,
        row: check.row,
        reportedMinor: reported,
        recomputedMinor: recomputed,
        deltaMinor: reported !== null && recomputed !== null ? reported - recomputed : null,
        ok,
        preservedReported: true,
      });
    }
  }
  return {
    checkCount: checks.length,
    passed: checks.filter((c) => c.ok).length,
    failed: checks.filter((c) => !c.ok).length,
    checks,
  };
}

function normalizeLabel(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export async function parseHistoricalPnlWorkbook(buffer) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { ok: false, error: "Workbook has no worksheet.", lines: [], verification: null };
  }

  const byLabel = new Map(OFFICIAL_NAC_KHOBAR_PNL_LINES.map((l) => [normalizeLabel(l.label), l]));
  const parsed = [];
  const valuesByColumn = { E: new Map(), G: new Map(), M: new Map(), O: new Map() };

  for (let rowNumber = 9; rowNumber <= 136; rowNumber += 1) {
    const excelRow = sheet.getRow(rowNumber);
    const labelCandidate =
      excelRow.getCell(1).value || excelRow.getCell(2).value || excelRow.getCell(3).value || "";
    const official = OFFICIAL_NAC_KHOBAR_PNL_LINES.find((l) => l.row === rowNumber);
    const matched = byLabel.get(normalizeLabel(labelCandidate)) || official;
    const amounts = {
      E: cellMinor(excelRow.getCell(5).value),
      G: cellMinor(excelRow.getCell(7).value),
      M: cellMinor(excelRow.getCell(13).value),
      O: cellMinor(excelRow.getCell(15).value),
    };
    for (const col of PNL_AMOUNT_COLUMNS) {
      valuesByColumn[col].set(rowNumber, amounts[col]);
    }
    parsed.push({
      row: rowNumber,
      label: official.label,
      reportedLabel: String(labelCandidate || ""),
      labelMatch: normalizeLabel(labelCandidate) === normalizeLabel(official.label) || !labelCandidate,
      mtdActualMinor: amounts.E,
      mtdBudgetMinor: amounts.G,
      ytdActualMinor: amounts.M,
      ytdBudgetMinor: amounts.O,
      matchedOfficialRow: matched.row,
    });
  }

  const verification = verifyPnlSubtotals(valuesByColumn);
  return {
    ok: true,
    sheetName: sheet.name,
    lines: parsed,
    verification,
    note: "Reported official totals are preserved. Recomputed values are shown beside them and never overwrite the source workbook.",
  };
}

export function buildReconciliationPanel({
  rows = [],
  weekDates = [],
  cashUpFreshThrough = null,
  foodicsFreshThrough = null,
  thresholdPct = null,
} = {}) {
  const expected = weekDates.length;
  const byDate = new Map();
  for (const row of rows || []) {
    const date = String(row.business_date || "").slice(0, 10);
    if (!weekDates.includes(date)) continue;
    if (byDate.has(date)) {
      return {
        status: "unavailable",
        reason: "Duplicate reconciliation dates detected.",
        coveredDays: byDate.size,
        expectedDays: expected,
        signedDeltaMinor: null,
        absVariancePct: null,
        thresholdPct: thresholdPct === "" || thresholdPct == null ? null : toFiniteNumber(thresholdPct),
        thresholdNote: HISTORICAL_VARIANCE_NOTE,
        staleSeparated: true,
      };
    }
    byDate.set(date, row);
  }

  const cashUpThrough = cashUpFreshThrough ? String(cashUpFreshThrough).slice(0, 10) : null;
  const foodicsThrough = foodicsFreshThrough ? String(foodicsFreshThrough).slice(0, 10) : null;
  const matchedThrough =
    cashUpThrough && foodicsThrough
      ? cashUpThrough < foodicsThrough
        ? cashUpThrough
        : foodicsThrough
      : cashUpThrough || foodicsThrough;

  let cashUpMinor = 0;
  let foodicsMinor = 0;
  let covered = 0;
  let staleSkipped = 0;
  for (const date of weekDates) {
    if (matchedThrough && date > matchedThrough) {
      staleSkipped += 1;
      continue;
    }
    const row = byDate.get(date);
    if (!row) continue;
    const cash = toHalalas(row.cash_up_sales);
    const foodics = toHalalas(row.post_discount_ex_vat ?? row.foodics_sales);
    if (cash === null || foodics === null) continue;
    cashUpMinor += cash;
    foodicsMinor += foodics;
    covered += 1;
  }

  if (covered === 0) {
    return {
      status: "unavailable",
      reason: "No matched Cash-Up vs Foodics days in the selected range.",
      coveredDays: 0,
      expectedDays: expected,
      signedDeltaMinor: null,
      absVariancePct: null,
      cashUpMinor: null,
      foodicsMinor: null,
      thresholdPct: thresholdPct === "" || thresholdPct == null ? null : toFiniteNumber(thresholdPct),
      thresholdNote: HISTORICAL_VARIANCE_NOTE,
      matchedThrough,
      staleSkipped,
      staleSeparated: true,
    };
  }

  const signedDeltaMinor = cashUpMinor - foodicsMinor;
  const absVariancePct = foodicsMinor === 0 ? null : (Math.abs(signedDeltaMinor) / Math.abs(foodicsMinor)) * 100;
  const threshold = thresholdPct === "" || thresholdPct == null ? null : toFiniteNumber(thresholdPct);
  let thresholdResult = "informational";
  if (threshold !== null && absVariancePct !== null) {
    thresholdResult = absVariancePct <= threshold ? "within_owner_threshold" : "outside_owner_threshold";
  }

  return {
    status: covered === expected && staleSkipped === 0 ? "live" : "partial",
    coveredDays: covered,
    expectedDays: expected,
    signedDeltaMinor,
    absVariancePct,
    cashUpMinor,
    foodicsMinor,
    thresholdPct: threshold,
    thresholdResult,
    thresholdNote: HISTORICAL_VARIANCE_NOTE,
    matchedThrough,
    staleSkipped,
    staleSeparated: true,
    displayDelta: formatMinorSar(signedDeltaMinor),
    displayVariance: absVariancePct === null ? UNAVAILABLE_LABEL : absVariancePct.toFixed(3) + "%",
  };
}

import ExcelJS from "exceljs";
import {
  OFFICIAL_NAC_KHOBAR_PNL_LINES,
  PNL_SUBTOTAL_CHECKS,
  buildLiveFinanceDraft,
  buildReconciliationPanel,
  financeWeekRevenue,
  financeConnectedRevenuePeriods,
  officialPnlLineCount,
  parseHistoricalPnlWorkbook,
  verifyPnlSubtotals,
} from "./financeCenterService";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "./weeklyReportingService";

describe("financeCenterService", () => {
  test("defines the exact 128 official rows and 16 total/subtotal markers", () => {
    expect(officialPnlLineCount()).toBe(128);
    expect(OFFICIAL_NAC_KHOBAR_PNL_LINES[0]).toMatchObject({ row: 9, label: "Cash Sales" });
    expect(OFFICIAL_NAC_KHOBAR_PNL_LINES[127]).toMatchObject({ row: 136, label: "Net Profit/(Loss)" });
    expect(OFFICIAL_NAC_KHOBAR_PNL_LINES.map((l) => l.row)).toEqual(
      Array.from({ length: 128 }, (_, i) => i + 9),
    );
    const totals = OFFICIAL_NAC_KHOBAR_PNL_LINES.filter((l) => l.kind !== "line");
    expect(totals).toHaveLength(16);
    expect(PNL_SUBTOTAL_CHECKS).toHaveLength(14);
  });

  test("does not infer Gross Profit, EBITDA, or Net Profit from connected revenue alone", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: eachIsoDateInclusive("2026-12-01", "2026-12-26").map((date) => ({
          source: "foodics",
          source_order_id: date,
          source_revision: "1",
          business_date: date,
          covers: 2,
          net_sales: 100,
          discount: 0,
          status: "completed",
        })),
      },
    });
    const draft = buildLiveFinanceDraft(snapshot);
    expect(draft.supplementaryConnectedRevenue.netSalesMinor).toBeGreaterThan(0);
    expect(draft.inferredProfit).toEqual({ grossProfit: null, ebitda: null, netProfit: null });
    expect(draft.lines.find((l) => l.row === 23).displayActual).toBe("Unavailable");
    expect(draft.lines.find((l) => l.row === 126).displayActual).toBe("Unavailable");
    expect(draft.lines.find((l) => l.row === 136).displayActual).toBe("Unavailable");
    expect(draft.lines.every((l) => l.mtdActual == null)).toBe(true);
  });

  test("verifies signed-negative subtotals and preserves reported exceptions", () => {
    const values = { E: new Map(), G: new Map(), M: new Map(), O: new Map() };
    for (const col of ["E", "G", "M", "O"]) {
      for (let row = 9; row <= 16; row += 1) values[col].set(row, 1000);
      values[col].set(17, 8000);
      for (let row = 18; row <= 21; row += 1) values[col].set(row, -500);
      values[col].set(22, -2000);
      values[col].set(23, 6000);
      for (let row = 24; row <= 44; row += 1) values[col].set(row, -100);
      values[col].set(45, -2100);
      for (let row = 46; row <= 48; row += 1) values[col].set(row, -200);
      values[col].set(49, -600);
      for (let row = 50; row <= 54; row += 1) values[col].set(row, -50);
      values[col].set(55, -250);
      for (let row = 56; row <= 59; row += 1) values[col].set(row, -40);
      values[col].set(60, -160);
      for (let row = 61; row <= 70; row += 1) values[col].set(row, -10);
      values[col].set(71, -100);
      for (let row = 72; row <= 107; row += 1) values[col].set(row, -5);
      values[col].set(108, -180);
      for (let row = 109; row <= 118; row += 1) values[col].set(row, -8);
      values[col].set(119, -80);
      values[col].set(120, -20);
      for (let row = 121; row <= 123; row += 1) values[col].set(row, -15);
      values[col].set(124, -45);
      values[col].set(125, -30);
      values[col].set(126, 6000 - 2100 - 600 - 250 - 160 - 100 - 180 - 80 - 20 - 45 - 30);
      for (let row = 127; row <= 129; row += 1) values[col].set(row, -25);
      values[col].set(130, -75);
      values[col].set(131, -10);
      values[col].set(132, 12);
      values[col].set(133, -3);
      values[col].set(134, 4);
      values[col].set(135, -1);
      values[col].set(136, values[col].get(126) + values[col].get(130) - 10 + 12 - 3 + 4 - 1);
    }
    values.E.set(17, 7990);
    const result = verifyPnlSubtotals(values);
    expect(result.checkCount).toBe(56);
    expect(result.failed).toBeGreaterThan(0);
    const failed = result.checks.find((c) => c.column === "E" && c.row === 17);
    expect(failed.ok).toBe(false);
    expect(failed.reportedMinor).toBe(7990);
    expect(failed.recomputedMinor).toBe(8000);
    expect(failed.preservedReported).toBe(true);
  });

  test("parses a local workbook and reports vs recomputes without overwriting", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("P&L");
    for (const line of OFFICIAL_NAC_KHOBAR_PNL_LINES) {
      sheet.getRow(line.row).getCell(1).value = line.label;
      sheet.getRow(line.row).getCell(5).value = line.kind === "line" ? 1 : 0;
    }
    for (let row = 9; row <= 16; row += 1) sheet.getRow(row).getCell(5).value = 10;
    sheet.getRow(17).getCell(5).value = 80;
    const buffer = await workbook.xlsx.writeBuffer();
    const parsed = await parseHistoricalPnlWorkbook(buffer);
    expect(parsed.ok).toBe(true);
    expect(parsed.lines).toHaveLength(128);
    expect(parsed.verification.checkCount).toBe(56);
    expect(parsed.lines.find((l) => l.row === 17).mtdActualMinor).toBe(8000);
  });

  test("keeps reconciliation informational when threshold is blank and guards zero denominators", () => {
    const weekDates = eachIsoDateInclusive("2026-12-20", "2026-12-26");
    const blank = buildReconciliationPanel({
      rows: weekDates.map((date) => ({
        business_date: date,
        cash_up_sales: 100,
        foodics_sales: 0,
      })),
      weekDates,
      thresholdPct: "",
    });
    expect(blank.thresholdPct).toBeNull();
    expect(blank.absVariancePct).toBeNull();
    expect(blank.thresholdResult).toBe("informational");

    const matched = buildReconciliationPanel({
      rows: weekDates.map((date) => ({
        business_date: date,
        cash_up_sales: 100.5,
        foodics_sales: 100,
      })),
      weekDates,
      cashUpFreshThrough: "2026-12-24",
      foodicsFreshThrough: "2026-12-26",
      thresholdPct: 1,
    });
    expect(matched.matchedThrough).toBe("2026-12-24");
    expect(matched.staleSkipped).toBe(2);
    expect(matched.coveredDays).toBe(5);
  });

  test("week revenue KPIs use completed-week canonical totals and stay Unavailable when the week is missing", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: eachIsoDateInclusive("2026-12-20", "2026-12-26").map((date) => ({
          source: "foodics",
          source_order_id: date,
          source_revision: "1",
          business_date: date,
          covers: 2,
          net_sales: 115,
          discount: 10,
          status: "completed",
        })),
      },
    });
    const week = financeWeekRevenue(snapshot);
    expect(week.netSalesMinor).toBe(snapshot.commercial.week.netSalesMinor);
    expect(week.grossSalesMinor).toBe(snapshot.commercial.week.grossSalesMinor);
    expect(week.vatMinor).toBe(snapshot.commercial.week.vatMinor);
    expect(week.discountMinor).toBe(snapshot.commercial.week.discountMinor);
    expect(week.netSalesMinor).not.toBeNull();
    expect(financeWeekRevenue({ commercial: { week: { netSalesMinor: null } } }).netSalesMinor).toBeNull();
    expect(financeWeekRevenue(null).grossSalesMinor).toBeNull();
  });

  test("supplementary connected revenue matches the canonical week KPI and stays Unavailable only when week revenue is missing", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: eachIsoDateInclusive("2026-12-20", "2026-12-26").map((date) => ({
          source: "foodics",
          source_order_id: date,
          source_revision: "1",
          business_date: date,
          covers: 2,
          net_sales: 115,
          discount: 0,
          status: "completed",
        })),
      },
    });
    expect(snapshot.commercial.week.netSalesMinor).not.toBeNull();
    expect(snapshot.commercial.mtd.netSalesMinor).toBeNull();
    const draft = buildLiveFinanceDraft(snapshot);
    expect(draft.supplementaryConnectedRevenue.netSalesMinor).toBe(snapshot.commercial.week.netSalesMinor);
    expect(draft.supplementaryConnectedRevenue.display).not.toBe("Unavailable");
    expect(draft.inferredProfit).toEqual({ grossProfit: null, ebitda: null, netProfit: null });

    const missing = buildLiveFinanceDraft({ commercial: { week: { netSalesMinor: null }, mtd: { netSalesMinor: null } } });
    expect(missing.supplementaryConnectedRevenue.display).toBe("Unavailable");
    expect(missing.supplementaryConnectedRevenue.netSalesMinor).toBeNull();
  });
});


test("finance never labels a month total as the selected week and preserves partial provenance", () => {
  const draft = buildLiveFinanceDraft({ branchId:"hettin", commercial: {
    week: { netSalesMinor: null, coverage:{label:"6/7 days"}, partial:{netSalesMinor:10000,label:"Partial covered sum"} },
    mtd: { netSalesMinor: 50000, coverage:{label:"26/26 days"} },
    ytd: { netSalesMinor: null, coverage:{label:"26/365 days"} },
    lyMtd: { netSalesMinor: 45000, coverage:{label:"26/26 days"} },
  } });
  expect(draft.supplementaryConnectedRevenue.netSalesMinor).toBeNull();
  expect(draft.connectedRevenuePeriods.find((p) => p.key === "week")).toMatchObject({netSalesMinor:null,partialMinor:10000,coverageLabel:"6/7 days"});
  expect(draft.connectedRevenuePeriods.find((p) => p.key === "mtd").netSalesMinor).toBe(50000);
  expect(draft.connectedRevenuePeriods.find((p) => p.key === "lyMtd").netSalesMinor).toBe(45000);
  expect(financeConnectedRevenuePeriods(null).every((p) => p.netSalesMinor === null)).toBe(true);
});

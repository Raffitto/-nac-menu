import ExcelJS from "exceljs";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "./weeklyReportingService";
import {
  buildFinancePnlWorkbook,
  buildMarlonStockWorkbook,
  buildWeeklyManagementWorkbook,
} from "./phase1ExportService";

function snapshot() {
  return buildWeeklySnapshotFromSources({
    branchId: "khobar",
    weekEnding: "2026-12-26",
    sources: {
      orders: eachIsoDateInclusive("2026-12-20", "2026-12-26").map((date) => ({
        source: "foodics",
        source_order_id: date,
        source_revision: "1",
        business_date: date,
        covers: 2,
        net_sales: 50,
        discount: 1,
        status: "closed",
      })),
      movements: [],
      recipes: [],
      ingredients: [],
    },
  });
}

async function reopen(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

describe("phase1ExportService", () => {
  test("roundtrips the Weekly Management workbook with four sheets and Unavailable cells", async () => {
    const buffer = await buildWeeklyManagementWorkbook(snapshot());
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Dashboard", "Data", "Source", "90 Days"]);
    const dashboard = workbook.getWorksheet("Dashboard");
    const budgetRow = dashboard.getSheetValues().flat().includes("Unavailable");
    expect(budgetRow).toBe(true);
  });

  test("roundtrips Marlon stock workbook with three Sunday-start sheets", async () => {
    const buffer = await buildMarlonStockWorkbook(snapshot());
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Wastage", "Transfer", "Staff Food"]);
    const wastage = workbook.getWorksheet("Wastage");
    expect(String(wastage.getRow(1).getCell(2).value)).toMatch(/Week Start: Sunday/);
    expect(wastage.getRow(3).values).toEqual(
      expect.arrayContaining(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]),
    );
  });

  test("roundtrips Finance P&L workbook with 128 official lines plus reconciliation", async () => {
    const buffer = await buildFinancePnlWorkbook(snapshot());
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      "NAC-Khobar P&L (128 Lines)",
      "Reconciliation & Provenance",
    ]);
    const pnl = workbook.getWorksheet("NAC-Khobar P&L (128 Lines)");
    const labels = [];
    pnl.eachRow((row) => {
      if (typeof row.getCell(1).value === "number" && row.getCell(1).value >= 9 && row.getCell(1).value <= 136) {
        labels.push(row.getCell(2).value);
      }
    });
    expect(labels).toHaveLength(128);
    expect(labels[0]).toBe("Cash Sales");
    expect(labels[127]).toBe("Net Profit/(Loss)");
    expect(pnl.getSheetValues().flat()).toContain("Unavailable");
  });
});

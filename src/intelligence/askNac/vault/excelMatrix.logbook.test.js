import ExcelJS from "exceljs";
import { parseMonthlyLogbookSheets } from "./parsers/parseMonthlyLogbookWorkbook";

async function loadExcelMatrix() {
  return import("../../../../supabase/functions/_shared/excelMatrix.ts");
}

async function loadSafeCellText() {
  return import("../../../../supabase/functions/_shared/safeCellText.ts");
}

describe("Daily Logbook Excel cell extraction", () => {
  test("safeCellText never throws on null, formula, richText, Date, or objects", async () => {
    const { safeCellText } = await loadSafeCellText();
    expect(safeCellText(null)).toBe("");
    expect(safeCellText(undefined)).toBe("");
    expect(safeCellText({ richText: [{ text: "Lunch" }, { text: " notes" }] })).toBe("Lunch notes");
    expect(safeCellText({ formula: "SUM(B2:B4)", result: null })).toBe("");
    expect(safeCellText({ formula: "SUM(B2:B4)", result: 12 })).toBe("12");
    expect(safeCellText({ text: null })).toBe("");
    expect(safeCellText(new Date("2026-12-15T00:00:00.000Z"))).toBe("2026-12-15");
    expect(safeCellText(0)).toBe("0");
    expect(safeCellText(false)).toBe("false");
  });

  test("December 2026 Daily Logbook workbook extracts despite null, empty, formula, and richText cells", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("15 Dec 2026");
    sheet.getCell("A1").value = "Business date";
    sheet.getCell("B1").value = "15 Dec 2026";
    sheet.getCell("A2").value = { richText: [{ text: "Lunch " }, { text: "notes" }] };
    sheet.getCell("B2").value = "Terrace was full.";
    sheet.getCell("A3").value = "Dinner notes";
    sheet.getCell("B3").value = null;
    sheet.getCell("A4").value = "Breakfast";
    sheet.getCell("B4").value = { formula: "SUM(C4:C4)", result: 4 };
    sheet.getCell("C4").value = 4;
    sheet.getCell("A5").value = "Total";
    sheet.getCell("B5").value = { formula: "B4", result: null };
    sheet.getCell("A6").value = "";
    sheet.getCell("A8").value = "Reception – Hostess";
    sheet.getCell("A9").value = "Shift";
    sheet.getCell("B9").value = "Reservations";
    sheet.getCell("C9").value = "Covers";
    sheet.getCell("D9").value = "Walk-ins";
    sheet.getCell("E9").value = "No-shows";
    sheet.getCell("F9").value = "Cancellations";
    sheet.getCell("A10").value = "Breakfast";
    sheet.getCell("B10").value = 4;
    sheet.getCell("C10").value = 10;
    sheet.getCell("D10").value = 2;
    sheet.getCell("E10").value = 0;
    sheet.getCell("F10").value = 1;
    sheet.getCell("A11").value = "Lunch";
    sheet.getCell("B11").value = 6;
    sheet.getCell("C11").value = 20;
    sheet.getCell("D11").value = 3;
    sheet.getCell("E11").value = 1;
    sheet.getCell("F11").value = 0;
    sheet.getCell("A12").value = "Dinner";
    sheet.getCell("B12").value = 5;
    sheet.getCell("C12").value = 12;
    sheet.getCell("D12").value = 1;
    sheet.getCell("E12").value = 0;
    sheet.getCell("F12").value = 0;
    sheet.getCell("A13").value = "Total";
    sheet.getCell("B13").value = 15;
    sheet.getCell("C13").value = 42;
    sheet.getCell("D13").value = 6;
    sheet.getCell("E13").value = 1;
    sheet.getCell("F13").value = 1;

    const buffer = await workbook.xlsx.writeBuffer();
    const { readExcelWorkbookModel } = await loadExcelMatrix();
    const model = await readExcelWorkbookModel(buffer);
    expect(model.SheetNames).toContain("15 Dec 2026");
    expect(model.Sheets["15 Dec 2026"].B1.v).toBe("15 Dec 2026");
    expect(String(model.Sheets["15 Dec 2026"].A2.v)).toMatch(/Lunch/);

    const parsed = parseMonthlyLogbookSheets(model, {
      branchId: "khobar",
      filename: "Logbook December Nac Khobar.xlsx",
      publishThrough: "2026-12-26",
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.sheets.some((row) => row.businessDate === "2026-12-15")).toBe(true);
  });
});

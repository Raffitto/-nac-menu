import * as XLSX from "xlsx";
import "./installSafeWriters";
import { csvCell, spreadsheetText, trustedFormula } from "./cellSafety";

test("numbers and dates stay literal while formula text cannot execute", () => {
  expect(spreadsheetText(-12.5)).toBe(-12.5);
  expect(spreadsheetText("-12.5")).toBe("-12.5");
  expect(spreadsheetText("=HYPERLINK(\"http://evil\")")).toBe("'=HYPERLINK(\"http://evil\")");
  expect(spreadsheetText("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
  expect(spreadsheetText("-1+1")).toBe("'-1+1");
  expect(csvCell("=1+1")).toBe("'=1+1");
  expect(csvCell(-5)).toBe("-5");
});

test("a workbook stores malicious prefixes as text and keeps an explicit formula", () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["=1+1", -5, new Date("2026-11-21T00:00:00Z"), trustedFormula("SUM(A1:A1)")],
  ]);
  expect(sheet.A1.t).toBe("s");
  expect(sheet.A1.f).toBeUndefined();
  expect(sheet.A1.v).toBe("'=1+1");
  expect(sheet.B1.t).toBe("n");
  expect(sheet.B1.v).toBe(-5);
  expect(sheet.D1.f).toBe("SUM(A1:A1)");
  const readBack = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true })[0];
  expect(String(readBack[0]).startsWith("'=")).toBe(true);
  expect(readBack[1]).toBe(-5);
});

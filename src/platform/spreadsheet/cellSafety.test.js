import { readUntrustedSheets } from "./readUntrustedWorkbook";
import { buildXlsxBuffer } from "./excelWorkbook";
import { csvCell, spreadsheetText, trustedFormula } from "./cellSafety";

test("numbers and dates stay literal while formula text cannot execute", () => {
  expect(spreadsheetText(-12.5)).toBe(-12.5);
  expect(spreadsheetText("-12.5")).toBe("-12.5");
  expect(spreadsheetText("=HYPERLINK(\"http://evil\")")).toBe("'=HYPERLINK(\"http://evil\")");
  expect(csvCell("=1+1")).toBe("'=1+1");
  expect(csvCell(-5)).toBe("-5");
});

test("a workbook stores malicious prefixes as text and keeps an explicit formula", async () => {
  const buffer = await buildXlsxBuffer([{
    name: "Cash Up",
    aoa: [["=1+1", -5, trustedFormula("SUM(A1:A1)")]],
  }]);
  const matrix = (await readUntrustedSheets(buffer))[0].matrix[0];
  expect(String(matrix[0]).startsWith("=")).toBe(false);
  expect(String(matrix[0])).toContain("1+1");
  expect(matrix[1]).toBe(-5);
  expect(String(matrix[2] ?? "").startsWith("=")).toBe(false);
});

import { readFirstSheetMatrix } from "./readUntrustedWorkbook";

test("an untrusted workbook does not return an executable formula string", async () => {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Orders");
  sheet.getCell("A1").value = { formula: "1+1", result: 2 };
  sheet.getCell("A2").value = "=HYPERLINK(\"http://evil\")";
  sheet.getCell("A3").value = 49;
  const buffer = await workbook.xlsx.writeBuffer();
  const matrix = await readFirstSheetMatrix(buffer);
  expect(matrix[0][0]).toBe(2);
  expect(String(matrix[1][0]).includes("HYPERLINK")).toBe(true);
  expect(String(matrix[1][0]).startsWith("=")).toBe(false);
  expect(matrix[2][0]).toBe(49);
  expect(Object.prototype.fortressSheet).toBeUndefined();
});

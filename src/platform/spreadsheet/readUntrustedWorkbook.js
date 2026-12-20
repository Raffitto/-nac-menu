import { documentLimitMessage, documentTooLarge, guardPrototype } from "../../restaurant/security/documentBoundary";
import { spreadsheetText } from "./cellSafety";

export const MAX_SHEET_ROWS = 5000;
export const MAX_SHEET_COLS = 200;

function cellValue(cell) {
  const value = cell?.value;
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object" && Array.isArray(value.richText)) {
    return spreadsheetText(value.richText.map((part) => part.text || "").join(""));
  }
  if (typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "formula")) {
    if (typeof value.result === "number" || typeof value.result === "string" || typeof value.result === "boolean") {
      return spreadsheetText(value.result);
    }
    return spreadsheetText(value.formula ? `=${String(value.formula).replace(/^=/, "")}` : "");
  }
  if (typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "text")) return spreadsheetText(value.text);
  return spreadsheetText(value);
}

export async function readUntrustedSheets(buffer) {
  const bytes = buffer?.byteLength ?? buffer?.length ?? 0;
  if (documentTooLarge(bytes)) throw new Error(documentLimitMessage());
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  await guardPrototype(() => workbook.xlsx.load(buffer));
  return workbook.worksheets.map((sheet) => {
    const matrix = [];
    const rowCount = Math.min(sheet.rowCount || 0, MAX_SHEET_ROWS);
    for (let r = 1; r <= rowCount; r += 1) {
      const row = sheet.getRow(r);
      const width = Math.min(row.cellCount || 0, MAX_SHEET_COLS);
      const values = [];
      for (let c = 1; c <= width; c += 1) values.push(cellValue(row.getCell(c)));
      matrix.push(values);
    }
    return { name: sheet.name, matrix };
  });
}

export async function readFirstSheetMatrix(buffer) {
  const sheets = await readUntrustedSheets(buffer);
  return sheets[0]?.matrix || [];
}

import { buildXlsxBuffer, downloadXlsxBuffer } from "./excelWorkbook";

export function book_new() {
  return { SheetNames: [], Sheets: {}, _sheets: [] };
}

export function aoa_to_sheet(aoa) {
  return { aoa };
}

export function json_to_sheet(rows) {
  return { rows };
}

export function book_append_sheet(workbook, sheet, name) {
  const safeName = String(name || "Sheet").slice(0, 31);
  workbook.SheetNames.push(safeName);
  workbook.Sheets[safeName] = sheet;
  workbook._sheets.push({ name: safeName, aoa: sheet.aoa, rows: sheet.rows });
}

export async function write(workbook) {
  return buildXlsxBuffer(workbook._sheets.map((sheet) => (
    sheet.aoa ? { name: sheet.name, aoa: sheet.aoa } : { name: sheet.name, rows: sheet.rows }
  )));
}

export async function writeFile(workbook, filename, canDownload = () => true) {
  const buffer = await write(workbook);
  if (canDownload()) downloadXlsxBuffer(buffer, filename);
  return buffer;
}

const utils = { book_new, aoa_to_sheet, json_to_sheet, book_append_sheet };
export { utils };

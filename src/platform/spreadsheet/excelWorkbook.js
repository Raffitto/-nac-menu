import { spreadsheetText } from "./cellSafety";

function excelCell(value) {
  if (value && typeof value === "object" && typeof value.__trustedFormula === "string") {
    return { formula: value.__trustedFormula };
  }
  return spreadsheetText(value);
}

function aoaFromObjects(rows) {
  if (!rows?.length) return [["Not enough data for this section yet."]];
  const headers = Object.keys(rows[0]);
  return [headers, ...rows.map((row) => headers.map((key) => row[key]))];
}

export async function buildXlsxBuffer(sheets) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NAC Hospitality OS";
  for (const sheet of sheets || []) {
    const name = String(sheet.name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet";
    const worksheet = workbook.addWorksheet(name);
    const rows = sheet.aoa || aoaFromObjects(sheet.rows);
    rows.forEach((row) => {
      worksheet.addRow((row || []).map(excelCell));
    });
  }
  return workbook.xlsx.writeBuffer();
}

export function downloadXlsxBuffer(buffer, filename) {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Untrusted workbook read for Drive ingestion. Replaces the vulnerable xlsx parser. */

function cellValue(value: unknown): unknown {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object" && value && "richText" in value && Array.isArray((value as { richText: Array<{ text?: string }> }).richText)) {
    return (value as { richText: Array<{ text?: string }> }).richText.map((part) => part.text || "").join("");
  }
  if (typeof value === "object" && value && "formula" in value) {
    const formula = value as { formula?: string; result?: unknown };
    if (typeof formula.result === "number" || typeof formula.result === "string" || typeof formula.result === "boolean") return formula.result;
    const text = formula.formula ? `=${String(formula.formula).replace(/^=/, "")}` : "";
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  }
  if (typeof value === "object" && value && "text" in value) return String((value as { text?: string }).text || "");
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text.trim()) ? `'${text}` : text;
}

function columnName(index: number) {
  let dividend = index;
  let name = "";
  while (dividend > 0) {
    const modulo = (dividend - 1) % 26;
    name = String.fromCharCode(65 + modulo) + name;
    dividend = Math.floor((dividend - modulo) / 26);
  }
  return name;
}

export async function readExcelWorkbookModel(buffer: Uint8Array | ArrayBuffer) {
  const loaded = await import("npm:exceljs@4.4.0");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const SheetNames: string[] = [];
  const Sheets: Record<string, Record<string, unknown>> = {};
  for (const sheet of workbook.worksheets) {
    SheetNames.push(sheet.name);
    const cells: Record<string, unknown> = {};
    let maxRow = 1;
    let maxColumn = 1;
    sheet.eachRow({ includeEmpty: false }, (row: { number: number; eachCell: Function }, rowNumber: number) => {
      maxRow = Math.max(maxRow, rowNumber);
      row.eachCell({ includeEmpty: false }, (cell: { value: unknown; text?: string }, columnNumber: number) => {
        maxColumn = Math.max(maxColumn, columnNumber);
        const value = cell.value;
        const address = `${columnName(columnNumber)}${rowNumber}`;
        if (value && typeof value === "object" && "formula" in (value as object)) {
          const formula = value as { formula?: string; result?: unknown };
          cells[address] = {
            t: typeof formula.result === "number" ? "n" : "s",
            v: formula.result ?? null,
            f: formula.formula || "",
            w: cell.text || "",
          };
          return;
        }
        const stored = cellValue(value);
        cells[address] = {
          t: typeof stored === "number" ? "n" : "s",
          v: stored,
          w: cell.text || String(stored ?? ""),
        };
      });
    });
    cells["!ref"] = `A1:${columnName(maxColumn)}${maxRow}`;
    Sheets[sheet.name] = cells;
  }
  return { SheetNames, Sheets };
}

export async function readExcelMatrices(buffer: Uint8Array | ArrayBuffer) {
  const loaded = await import("npm:exceljs@4.4.0");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook.worksheets.map((sheet: {
    name: string;
    rowCount: number;
    getRow: (index: number) => { cellCount: number; getCell: (index: number) => { value: unknown } };
  }) => {
    const matrix: unknown[][] = [];
    const rowCount = Math.min(sheet.rowCount || 0, 5000);
    for (let rowIndex = 1; rowIndex <= rowCount; rowIndex += 1) {
      const row = sheet.getRow(rowIndex);
      const width = Math.min(row.cellCount || 0, 200);
      const values: unknown[] = [];
      for (let column = 1; column <= width; column += 1) values.push(cellValue(row.getCell(column).value));
      matrix.push(values);
    }
    return { name: sheet.name, matrix };
  });
}

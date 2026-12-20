/** Spreadsheet values that Excel or another sheet app must not execute. */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function isPlainNumber(value) {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && PLAIN_NUMBER.test(value.trim());
}

export function trustedFormula(expression) {
  const body = String(expression || "").trim().replace(/^=/, "");
  if (!body || !/^[A-Za-z][A-Za-z0-9_().:,+\-*/ ]*$/.test(body)) {
    throw new Error("formula_not_allowed");
  }
  return { __trustedFormula: body };
}

export function spreadsheetText(value) {
  if (value == null || typeof value === "number" || typeof value === "boolean" || value instanceof Date) return value;
  if (value && typeof value === "object" && typeof value.__trustedFormula === "string") return value;
  const text = String(value);
  if (isPlainNumber(text)) return text.trim();
  if (FORMULA_PREFIX.test(text)) return `'${text}`;
  return text;
}

export function csvCell(value) {
  const safe = spreadsheetText(value);
  if (safe && typeof safe === "object") return "";
  const str = safe == null ? "" : safe instanceof Date ? safe.toISOString() : String(safe);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

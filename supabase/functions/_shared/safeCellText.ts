/**
 * Defensive Excel/cell text extraction.
 * Never calls `.toString()` on null or undefined.
 */

export function safeCellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : "";
  }
  if (typeof value === "object") {
    const record = value as {
      richText?: Array<{ text?: unknown }>;
      result?: unknown;
      text?: unknown;
      formula?: unknown;
      hyperlink?: unknown;
    };
    if (Array.isArray(record.richText)) {
      return record.richText.map((part) => safeCellText(part?.text)).join("");
    }
    if ("result" in record) return safeCellText(record.result);
    if ("text" in record) return safeCellText(record.text);
    if ("formula" in record) return safeCellText(record.formula);
    return "";
  }
  return "";
}

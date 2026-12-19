/** Limits for untrusted PDF, spreadsheet, and document uploads. Parsing stays in-process. */

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 40;

export function documentTooLarge(byteLength) {
  const size = Number(byteLength);
  return Number.isFinite(size) && size > MAX_DOCUMENT_BYTES;
}

export function documentLimitMessage() {
  return `This file is larger than ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB. Split it and upload the smaller file.`;
}

export function pdfReadOptions(data) {
  return {
    data,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true,
  };
}

export function guardPrototype(parse) {
  const before = new Set(Object.getOwnPropertyNames(Object.prototype));
  try {
    return parse();
  } finally {
    for (const key of Object.getOwnPropertyNames(Object.prototype)) {
      if (before.has(key)) continue;
      try {
        delete Object.prototype[key];
      } catch {
        // A frozen prototype cannot be cleaned here. The caller still receives the parse result.
      }
    }
  }
}

export function neutralizeSpreadsheetCell(value) {
  if (typeof value !== "string") return value;
  if (/^[=+\-@\t\r]/.test(value)) return `'${value}`;
  return value;
}

export function stripDangerousKeys(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripDangerousKeys);
  const next = {};
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "prototype" || key === "constructor") continue;
    next[key] = stripDangerousKeys(value[key]);
  }
  return next;
}

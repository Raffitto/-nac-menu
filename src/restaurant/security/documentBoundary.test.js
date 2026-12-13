import {
  documentLimitMessage,
  documentTooLarge,
  guardPrototype,
  MAX_DOCUMENT_BYTES,
  neutralizeSpreadsheetCell,
  pdfReadOptions,
  stripDangerousKeys,
} from "./documentBoundary";

test("document uploads above 20 MB are refused before parsing", () => {
  expect(documentTooLarge(MAX_DOCUMENT_BYTES)).toBe(false);
  expect(documentTooLarge(MAX_DOCUMENT_BYTES + 1)).toBe(true);
  expect(documentTooLarge(undefined)).toBe(false);
  expect(documentLimitMessage()).toContain("20 MB");
});

test("pdf text extraction does not enable eval", () => {
  expect(pdfReadOptions(new Uint8Array())).toMatchObject({ isEvalSupported: false });
});

test("spreadsheet formula text is stored as text", () => {
  expect(neutralizeSpreadsheetCell("=CMD()")).toBe("'=CMD()");
  expect(neutralizeSpreadsheetCell("+1")).toBe("'+1");
  expect(neutralizeSpreadsheetCell("@sum")).toBe("'@sum");
  expect(neutralizeSpreadsheetCell("Latte")).toBe("Latte");
  expect(neutralizeSpreadsheetCell(159)).toBe(159);
});

test("prototype keys are removed and pollution from a parse is cleared", () => {
  expect(stripDangerousKeys({ safe: 1, constructor: { polluted: true } }).constructor).toBe(Object);
  const parsed = guardPrototype(() => {
    Object.prototype.fortressProbe = true;
    return { ok: true };
  });
  expect(parsed.ok).toBe(true);
  expect(Object.prototype.fortressProbe).toBeUndefined();
});
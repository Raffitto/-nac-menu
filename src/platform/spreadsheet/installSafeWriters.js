import * as XLSX from "xlsx";
import { spreadsheetText } from "./cellSafety";

if (!XLSX.utils.__nacSafeWriters) {
  const aoa = XLSX.utils.aoa_to_sheet.bind(XLSX.utils);
  const json = XLSX.utils.json_to_sheet.bind(XLSX.utils);
  XLSX.utils.aoa_to_sheet = (rows, opts) => {
    const formulas = [];
    const plain = (rows || []).map((row, r) => (row || []).map((cell, c) => {
      if (cell && typeof cell === "object" && typeof cell.__trustedFormula === "string") {
        formulas.push([r, c, cell.__trustedFormula]);
        return 0;
      }
      return spreadsheetText(cell);
    }));
    const sheet = aoa(plain, opts);
    formulas.forEach(([r, c, formula]) => {
      const address = XLSX.utils.encode_cell({ r, c });
      sheet[address] = { t: "n", f: formula, v: 0 };
    });
    return sheet;
  };
  XLSX.utils.json_to_sheet = (rows, opts) => json(
    (rows || []).map((row) => {
      const next = {};
      Object.entries(row || {}).forEach(([key, value]) => {
        next[key] = spreadsheetText(value);
      });
      return next;
    }),
    opts,
  );
  XLSX.utils.__nacSafeWriters = true;
}

export default XLSX;

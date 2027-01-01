import { classifyDataState, formatDataStateValue } from "./dataStateTaxonomy";
import { filterOutVerifyRecords, isVerifyTestRecord } from "./liveCommercialDataService";

describe("dataStateTaxonomy", () => {
  test("keeps genuine zero distinct from missing, stale, and unreconciled", () => {
    expect(classifyDataState({ value: 0 }).state).toBe("zero");
    expect(classifyDataState({ value: 0 }).displayValue).toBe(0);
    expect(classifyDataState({ value: null }).state).toBe("unavailable");
    expect(classifyDataState({ value: null }).displayValue).toBeNull();
    expect(classifyDataState({ available: false, value: 12 }).state).toBe("unavailable");
    expect(classifyDataState({ failed: true, value: 12 }).state).toBe("unavailable");
    expect(classifyDataState({ value: 40, stale: true, lastUpdated: "2026-11-12" })).toMatchObject({
      state: "stale",
      lastUpdated: "2026-11-12",
    });
    expect(classifyDataState({ value: 18, unreconciled: true }).state).toBe("unreconciled");
    expect(classifyDataState({ value: 22, partial: true }).state).toBe("partial");
    expect(classifyDataState({ value: null, partial: true }).state).toBe("unavailable");
    expect(formatDataStateValue(classifyDataState({ value: null }))).toBe("Unavailable");
    expect(formatDataStateValue(classifyDataState({ value: 0 }))).toBe("0");
  });

  test("filters VERIFY test rows without dropping legitimate inventory records", () => {
    const rows = [
      { id: "ok", invoice_number: "INV-2026-0812", notes: "Produce" },
      { id: "v1", invoice_number: "INV-OCR-VERIFY-1784042010712-OCR-1" },
      { id: "v2", invoice_number: "PHASE-B-VERIFY-FINAL-20260807" },
      { id: "v3", notes: "DUPLICATE-VERIFY-1784043077024" },
    ];
    expect(isVerifyTestRecord(rows[0])).toBe(false);
    expect(filterOutVerifyRecords(rows).map((r) => r.id)).toEqual(["ok"]);
  });
});

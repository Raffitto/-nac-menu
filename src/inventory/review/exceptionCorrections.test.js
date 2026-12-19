import { applyExceptionCorrections, validateExceptionCorrection } from "./exceptionCorrections";

test("rejects invented and incomplete corrections", () => {
  expect(validateExceptionCorrection({
    observationKey: "x",
    field: "line_unit",
    value: "Gm",
    invented: true,
    verification: "VERIFIED_SOURCE",
    sourceFile: "a",
    sourceObservedOn: "2026-10-01",
    sourceSha256: "h",
  }).reason).toBe("invented_values_forbidden");
});

test("records resolution history for Work-verified units and conversions", () => {
  const result = applyExceptionCorrections({
    lines: [{
      observationKey: "miss-1",
      lineUnitStatus: "MISSING",
      recoveredLineUnit: null,
      lineUnitEvidence: [],
      lineToStorageConversionStatus: "CONFLICTING",
    }],
    corrections: [
      {
        observationKey: "miss-1",
        field: "line_unit",
        value: "Ml",
        sourceFile: "exports/a.csv",
        sourceObservedOn: "2026-09-01",
        sourceSha256: "sha",
        verification: "VERIFIED_SOURCE",
      },
      {
        observationKey: "miss-1",
        field: "line_to_storage_factor",
        value: 0.001,
        sourceFile: "exports/a.csv",
        sourceObservedOn: "2026-09-01",
        sourceSha256: "sha",
        verification: "VERIFIED_SOURCE",
      },
    ],
  });
  expect(result.applied).toHaveLength(2);
  expect(result.history).toHaveLength(2);
  expect(result.lines[0].lineUnitStatus).toBe("DERIVABLE");
  expect(result.lines[0].lineToStorageConversionStatus).toBe("DERIVABLE");
  expect(result.inventedValues).toBe(0);
});

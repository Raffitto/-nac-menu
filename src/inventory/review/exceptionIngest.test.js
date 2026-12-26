import { EXCEPTION_TARGETS, ingestExceptionCorrections } from "./exceptionIngest";

test("awaits Work package without inventing exception evidence", () => {
  const result = ingestExceptionCorrections({
    packagePath: "staging/recipe-evidence/missing-work-corrections.json",
    lines: [],
    products: [],
    placements: [],
  });
  expect(result.ok).toBe(false);
  expect(result.reason).toBe("package_missing");
  expect(EXCEPTION_TARGETS.missingUnits).toBe(162);
  expect(EXCEPTION_TARGETS.conversionConflicts).toBe(17);
});

test("recalculates readiness after verified corrections", () => {
  const result = ingestExceptionCorrections({
    products: [{ recordType: "foodics_product", nativeId: "p1", name: "Affogato", sku: "sk" }],
    placements: [{ foodicsProductIdentity: "foodics_product:p1" }],
    lines: [{
      parentIdentity: "foodics_product:p1",
      priorityTier: 0,
      observationKey: "x1",
      childFoodicsInventoryIdentity: "foodics_inventory_item:i1",
      observedQuantity: 1,
      lineUnitStatus: "MISSING",
      recoveredLineUnit: null,
      lineUnitEvidence: [],
      lineToStorageConversionStatus: "DERIVABLE",
      lineToStorageFactor: 1,
      nacIngredientIdentityStatus: "MISSING",
      nacIngredientId: null,
      sourceLineCostEvidenceIds: [],
      historicalPriceEvidenceIds: [],
    }],
    corrections: [{
      observationKey: "x1",
      field: "line_unit",
      value: "Pc",
      sourceFile: "a.csv",
      sourceObservedOn: "2026-10-01",
      sourceSha256: "abc",
      verification: "VERIFIED_SOURCE",
    }],
  });
  expect(result.awaitingWork).toBe(false);
  expect(result.applied).toHaveLength(1);
  expect(result.document.counts.reviewable).toBe(1);
});

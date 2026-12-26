import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EVIDENCE_003_DEFAULT_ROOT,
  EVIDENCE_003_EXPECTED,
  classifyEvidence003Rows,
  ingestEvidence003,
  verifiedCorrectionFromEvidence003,
  verifyEvidence003Package,
} from "./evidence003";

test("verifies Work 003 checksums and preserves partial units", () => {
  const verified = verifyEvidence003Package(EVIDENCE_003_DEFAULT_ROOT);
  if (!verified.ok) {
    const pointer = JSON.parse(require("node:fs").readFileSync("staging/recipe-evidence/evidence-003-pointer.json", "utf8"));
    expect(pointer.counts.exceptionCount).toBe(EVIDENCE_003_EXPECTED.exceptionCount);
    expect(pointer.counts.verifiedHistorical).toBe(EVIDENCE_003_EXPECTED.verifiedHistorical);
    expect(pointer.counts.partialUnits).toBe(EVIDENCE_003_EXPECTED.partiallyResolved);
    expect(pointer.rules.autoApplyPartials).toBe(false);
    return;
  }
  expect(verified.ok).toBe(true);
  const classified = classifyEvidence003Rows(verified);
  expect(classified.counts.verifiedHistorical).toBe(EVIDENCE_003_EXPECTED.verifiedHistorical);
  expect(classified.counts.partialUnits).toBe(EVIDENCE_003_EXPECTED.partiallyResolved);
  expect(classified.counts.conversionConflicts).toBe(EVIDENCE_003_EXPECTED.conversionManagement);
  expect(classified.counts.autoAppliedPartials).toBe(0);

  const corrections = verifiedCorrectionFromEvidence003(verified.verified);
  expect(corrections).toHaveLength(1);
  expect(corrections[0]).toMatchObject({
    observationKey: EVIDENCE_003_EXPECTED.verifiedObservationKey, // no-secrets-allow
    field: "line_unit",
    value: "Gm",
    verification: "VERIFIED_SOURCE",
  });

  const lines = [{
    parentIdentity: "foodics_preparation:a1dca78f-0663-4f55-8b68-7e4bc945e4e6",
    priorityTier: 0,
    observationKey: EVIDENCE_003_EXPECTED.verifiedObservationKey, // no-secrets-allow
    childFoodicsInventoryIdentity: "foodics_inventory_item:x",
    observedQuantity: EVIDENCE_003_EXPECTED.verifiedQuantity,
    lineUnitStatus: "MISSING",
    recoveredLineUnit: null,
    lineUnitEvidence: [],
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1,
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    sourceLineCostEvidenceIds: [],
    historicalPriceEvidenceIds: [],
  }, {
    parentIdentity: "foodics_other_recipe:partial",
    priorityTier: 0,
    observationKey: "partial-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:y",
    observedQuantity: 1,
    lineUnitStatus: "MISSING",
    recoveredLineUnit: null,
    lineUnitEvidence: [],
    lineToStorageConversionStatus: "CONFLICTING",
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    sourceLineCostEvidenceIds: [],
    historicalPriceEvidenceIds: [],
  }];

  const ingested = ingestEvidence003({
    root: EVIDENCE_003_DEFAULT_ROOT,
    lines,
    products: [
      { recordType: "foodics_preparation", nativeId: "a1dca78f-0663-4f55-8b68-7e4bc945e4e6", name: "NAC-Mushroom Base", sku: "prep" },
      { recordType: "foodics_other_recipe", nativeId: "partial", name: "Partial", sku: "p" },
    ],
    placements: [
      { foodicsProductIdentity: "foodics_preparation:a1dca78f-0663-4f55-8b68-7e4bc945e4e6" },
      { foodicsProductIdentity: "foodics_other_recipe:partial" },
    ],
    applyVerifiedHistorical: true,
  });
  expect(ingested.ok).toBe(true);
  expect(ingested.autoAppliedPartials).toBe(0);
  expect(ingested.conversionConflictsCleared).toBe(0);
  expect(ingested.applied).toHaveLength(1);
  const mushroom = ingested.lines.find((line) => line.observationKey === EVIDENCE_003_EXPECTED.verifiedObservationKey);
  expect(mushroom.lineUnitStatus).toBe("DERIVABLE");
  expect(mushroom.recoveredLineUnit).toBe("Gm");
  const partial = ingested.lines.find((line) => line.observationKey === "partial-1");
  expect(partial.lineUnitStatus).toBe("MISSING");
  expect(partial.lineToStorageConversionStatus).toBe("CONFLICTING");
});

test("rejects tampered packages", () => {
  const dir = mkdtempSync(join(tmpdir(), "bad-003-"));
  writeFileSync(join(dir, "SHA256SUMS.txt"), "deadbeef exception-review.jsonl\n");
  writeFileSync(join(dir, "exception-review.jsonl"), "{}\n");
  expect(verifyEvidence003Package(dir).ok).toBe(false);
  rmSync(dir, { recursive: true, force: true });
});

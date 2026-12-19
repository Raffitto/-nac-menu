import { buildRecipeEvidenceDryRun } from "./recipeEvidenceBridge";

function sample() {
  return {
    products: [
      { recordType: "foodics_product", nativeId: "p1", sku: "sk-1", identity: "foodics_product:p1", operationallyApproved: false, effectiveFrom: null },
      { recordType: "foodics_product", nativeId: "p2", sku: "sk-2", identity: "foodics_product:p2", operationallyApproved: false, effectiveFrom: null },
    ],
    ingredients: [
      { recordType: "foodics_inventory_item", nativeId: "i1", sku: "sk-1", identity: "foodics_inventory_item:i1", nacIngredientId: null, operationallyApproved: false },
    ],
    recipes: [
      { recordType: "foodics_preparation", nativeId: "p1", sku: "sk-1", identity: "foodics_preparation:p1", operationallyApproved: false, effectiveFrom: null },
    ],
    lines: [
      { observationKey: "line-1", childInventoryIdentity: "foodics_inventory_item:i1", childRecipeIdentity: null, observedLineUnit: null, effectiveFrom: null, operationallyApproved: false },
      { observationKey: "line-2", childInventoryIdentity: "foodics_inventory_item:missing", childRecipeIdentity: null, observedLineUnit: null, effectiveFrom: null, operationallyApproved: false },
    ],
    modifiers: [
      { productIdentity: "foodics_product:p1", recipeEffect: null },
      { productIdentity: "foodics_product:absent", recipeEffect: null },
    ],
    placements: [
      { nacPlacementId: "nac-1", foodicsProductIdentity: "foodics_product:p1", branchId: "khobar" },
      { nacPlacementId: "nac-2", foodicsProductIdentity: "foodics_product:p1", branchId: "riyadh" },
    ],
    staging: {
      branchId: "khobar",
      cataloguePlacementIds: ["nac-1"],
      inventoryRecipeCount: 0,
      inventoryIngredientCount: 0,
      recipeSnapshotCount: 1,
    },
  };
}

test("the dry-run keeps duplicate SKUs apart and does not fill missing units", () => {
  const report = buildRecipeEvidenceDryRun(sample());
  expect(report.writes).toBe(0);
  expect(report.approvedForConsumption).toBe(false);
  expect(report.nativeIdUniqueness.ok).toBe(true);
  expect(report.duplicateSkus.keptSeparate).toBe(true);
  expect(report.duplicateSkus.skusWithMultipleTypedIdentities).toBe(1);
  expect(report.duplicateSkus.sample[0].identities).toEqual([
    "foodics_inventory_item:i1",
    "foodics_preparation:p1",
    "foodics_product:p1",
  ]);
  expect(report.missingUnits).toBe(2);
  expect(report.linesFilledUnit).toBeUndefined();
  expect(report.cataloguePlacements).toMatchObject({
    matchedInPublishedCatalogue: 1,
    missingFromPublishedCatalogue: 1,
    wrongBranch: 1,
  });
  expect(report.ingredients.brokenLineReferences).toEqual(["line-2"]);
  expect(report.modifiers.problems).toEqual([{ productIdentity: "foodics_product:absent", reason: "product_not_in_evidence" }]);
  expect(report.staging.inventoryRecipeCount).toBe(0);
  expect(buildRecipeEvidenceDryRun(sample())).toEqual(report);
});

test("phase 2 evidence keeps derived units, missing units, conflicts, and costs unapproved", () => {
  const input = sample();
  input.products.push({
    recordType: "foodics_product",
    nativeId: "p3",
    sku: "sk-3",
    identity: "foodics_product:p3",
    operationallyApproved: false,
    effectiveFrom: null,
  });
  input.placements.push(
    { nacPlacementId: "nac-3", foodicsProductIdentity: "foodics_product:p3", branchId: "khobar" },
    { nacPlacementId: "nac-4", foodicsProductIdentity: "foodics_product:p2", branchId: "khobar" },
  );
  const missing = {
    parentIdentity: "foodics_product:p1",
    priorityTier: 0,
    childFoodicsInventoryIdentity: "foodics_inventory_item:i1",
    childRecipeIdentity: "foodics_preparation:p1",
    ingredientIdentityStatus: "VERIFIED",
    quantityStatus: "VERIFIED",
    observedQuantity: 20,
    lineUnitStatus: "MISSING",
    recoveredLineUnit: null,
    lineUnitEvidence: [],
    lineToStorageConversionStatus: "MISSING",
    lineToStorageFactor: null,
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    effectiveFrom: null,
  };
  const conflict = {
    ...missing,
    parentIdentity: "foodics_product:p2",
    childRecipeIdentity: null,
    observedQuantity: 9,
    lineUnitStatus: "DERIVABLE",
    recoveredLineUnit: "Gm",
    lineUnitEvidence: [{ sourceFile: "sources/oct18-products-ingredients-2026.csv", sourceUnit: "Gm" }],
    lineToStorageConversionStatus: "CONFLICTING",
  };
  const ready = {
    ...conflict,
    parentIdentity: "foodics_product:p3",
    observedQuantity: 70,
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1000,
    nacIngredientId: "should-not-count-without-verified-status",
  };
  input.phase2 = {
    lines: [missing, conflict, ready],
    costObservations: [{
      status: "SOURCE_OBSERVED_NOT_APPROVED_COST",
      costEffectiveDate: null,
      currency: null,
      observedIngredientCost: "3.5",
    }],
    historicalPrices: [{ status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION" }],
  };
  const report = buildRecipeEvidenceDryRun(input);
  expect(report.phase2).toMatchObject({
    writes: 0,
    approvedForConsumption: false,
    nativeIngredientIdentities: 3,
    observedQuantities: 3,
    derivedUnits: 2,
    missingUnits: 1,
    conversionConflicts: 1,
    costObservations: 1,
    approvedCurrentCosts: 0,
    identityBridges: { verified: 0, unresolved: 3 },
    catalogueRecipes: {
      withObservedLines: 3,
      eligibleForManagerReview: 1,
      blockedByMissingUnits: 1,
      blockedByConversionConflicts: 1,
      blockedByMissingEffectiveVersion: 3,
      eligibleForActivation: 0,
    },
    duplicateRecipesCreated: 0,
  });
  expect(missing.recoveredLineUnit).toBeNull();
  expect(buildRecipeEvidenceDryRun(input)).toEqual(report);
});

test("a repeated native identity is reported and not collapsed", () => {
  const input = sample();
  input.products.push({ ...input.products[0] });
  const report = buildRecipeEvidenceDryRun(input);
  expect(report.nativeIdUniqueness.ok).toBe(false);
  expect(report.nativeIdUniqueness.duplicates).toEqual(["foodics_product:p1"]);
});

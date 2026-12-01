import { buildRecipeReviewDocument, evaluateRecipeApproval, presentRecipeReview } from "./recipeReview";

function line(overrides) {
  return {
    parentIdentity: "foodics_product:p1",
    priorityTier: 0,
    observationKey: "line-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:i1",
    childRecipeIdentity: null,
    observedQuantity: 20,
    lineUnitStatus: "DERIVABLE",
    recoveredLineUnit: "Gm",
    nativeLineUnit: null,
    lineUnitEvidence: [{ sourceFile: "sources/oct18.csv", sourceObservedOn: "2026-10-18", sourceRow: 2 }],
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1,
    lineToStorageNote: "compatible factor",
    sourceLineCostEvidenceIds: ["cost-1"],
    historicalPriceEvidenceIds: [],
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    effectiveFrom: null,
    ...overrides,
  };
}

function documentFrom(lines) {
  return buildRecipeReviewDocument({
    products: [
      { recordType: "foodics_product", nativeId: "p1", name: "Affogato", sku: "sk-1175" },
      { recordType: "foodics_product", nativeId: "p2", name: "Eggs", sku: "sk-1320" },
    ],
    placements: [
      { foodicsProductIdentity: "foodics_product:p1" },
      { foodicsProductIdentity: "foodics_product:p2" },
    ],
    lines,
  });
}

test("reviewable evidence stays unapproved and blocked evidence keeps its reason", () => {
  const document = documentFrom([
    line({}),
    line({
      parentIdentity: "foodics_product:p2",
      observationKey: "line-2",
      lineUnitStatus: "MISSING",
      recoveredLineUnit: null,
      lineUnitEvidence: [],
      lineToStorageConversionStatus: "CONFLICTING",
      lineToStorageFactor: 5,
    }),
  ]);
  expect(document.operational).toBe(false);
  expect(document.approvedForConsumption).toBe(false);
  expect(document.counts).toEqual({ catalogueRecipes: 2, reviewable: 1, blocked: 1 });
  expect(document.reviewable[0]).toMatchObject({
    productName: "Affogato",
    approvalStatus: "unapproved",
    reviewable: true,
    blockingReasons: ["missing_effective_version", "missing_nac_ingredient"],
  });
  expect(document.reviewable[0].lines[0]).toMatchObject({
    quantity: 20,
    unit: "Gm",
    nativeUnit: null,
    approvedCost: null,
    mappingStatus: "unresolved",
    historicalCostEvidence: 1,
  });
  expect(document.blocked[0].blockingReasons).toEqual([
    "missing_unit",
    "conversion_conflict",
    "missing_effective_version",
    "missing_nac_ingredient",
  ]);
  expect(document.blocked[0].lines[0].unit).toBeNull();
  expect(document.blocked[0].lines[0].conversionFactor).toBeNull();
});

test("a manager sees Khobar evidence, and another branch or role does not", () => {
  const document = documentFrom([line({})]);
  const manager = presentRecipeReview({
    document,
    role: "branch_manager",
    branchIds: ["khobar"],
    branchId: "khobar",
  });
  expect(manager.authorized).toBe(true);
  expect(manager.reviewable).toHaveLength(1);
  expect(presentRecipeReview({ document, role: "branch_gm", branchIds: ["riyadh"], branchId: "khobar" }).authorized).toBe(false);
  expect(presentRecipeReview({ document, role: "branch_manager", branchIds: ["khobar"], branchId: "riyadh" }).reason).toBe("branch_isolated");
  expect(presentRecipeReview({ document, role: "waiter", branchIds: ["khobar"], branchId: "khobar" }).reason).toBe("manager_required");
});

test("recovered evidence cannot be approved or consumed from a client flag", () => {
  const document = documentFrom([line({})]);
  const decision = evaluateRecipeApproval({
    role: "branch_manager",
    branchIds: ["khobar"],
    branchId: "khobar",
    recipe: { ...document.reviewable[0], approved: true },
    explicitApproval: { confirmed: true, role: "branch_manager", effectiveFrom: "2026-12-01", approved: true },
  });
  expect(decision).toMatchObject({
    permitted: false,
    executed: false,
    approved: false,
    activated: false,
    consumptionPosted: false,
    writes: [],
    effectiveFrom: null,
  });
  expect(decision.reasons).toContain("unverified_ingredient");
  const branchManager = evaluateRecipeApproval({
    role: "branch_gm",
    branchIds: ["khobar"],
    branchId: "khobar",
    recipe: document.reviewable[0],
    explicitApproval: { confirmed: true, role: "branch_gm", effectiveFrom: "2026-12-01" },
  });
  expect(branchManager.approved).toBe(false);
  expect(branchManager.reasons).toContain("manager_required");
});

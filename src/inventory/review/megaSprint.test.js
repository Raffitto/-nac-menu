import { buildHighConfidenceIngredientProposals, applyManagerIngredientDecision } from "./ingredientProposals";
import { createIngredientRegistry } from "./ingredientRegistry";
import { classifyRecipeExceptions, workRequestForExceptions } from "./exceptionQueue";
import { proposeRecipeDraftVersion, evaluateDraftApprovalReadiness } from "./recipeDraftVersion";
import { classifyEvidenceCost, calculateRecipeEvidenceCost, foodCostPercentage } from "./costIntelligence";
import { loadEvidencePackage, readAuthoritativeEvidence } from "./evidencePackage";
import { buildRecipeReviewDocument } from "./recipeReview";
import { planEligibleKitchenConsumption } from "../../restaurant/inventory/consumptionEligibility";
import { canAdvanceAffogatoStage, recordAffogatoHandoff, preparationLabelWithHandoff } from "../../restaurant/service/affogatoHandoff";

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("end-to-end readiness: proposal → verify → draft → reject unapproved consumption", () => {
  const ingredients = [{
    recordType: "foodics_inventory_item",
    nativeId: "native-1",
    sku: "sk-unique",
    name: "Coffee Beans",
    inventoryIngredientUnitObserved: "Gm",
    sourceFile: "foodics-inventory-items.json",
    sourceObservedAt: "2026-11-07",
    sourceSha256: "abc",
  }];
  const lines = [{
    parentIdentity: "foodics_product:p1",
    priorityTier: 0,
    observationKey: "line-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:native-1",
    observedQuantity: 9,
    lineUnitStatus: "DERIVABLE",
    recoveredLineUnit: "Gm",
    lineUnitEvidence: [{ sourceFile: "sources/oct18.csv", sourceRow: 1 }],
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1,
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    sourceLineCostEvidenceIds: ["cost-1"],
    historicalPriceEvidenceIds: [],
  }];
  const products = [{ recordType: "foodics_product", nativeId: "p1", name: "Affogato", sku: "sk-1175" }];
  const placements = [{ foodicsProductIdentity: "foodics_product:p1" }];
  const document = buildRecipeReviewDocument({ products, placements, lines });
  expect(document.counts.reviewable).toBe(1);

  const proposals = buildHighConfidenceIngredientProposals({ ingredients, lines });
  expect(proposals.counts.proposals).toBeGreaterThan(0);
  const proposal = proposals.proposals[0];
  const verified = applyManagerIngredientDecision({
    registry: createIngredientRegistry(),
    proposal,
    decision: { action: "verify", nacIngredientId: UUID },
    actor: { role: "branch_manager", email: "gm@nac.test" },
  });
  expect(verified.ok).toBe(true);
  expect(verified.record.active).toBe(false);
  expect(verified.record.humanCode).toMatch(/^NAC-I-/);

  const draft = proposeRecipeDraftVersion({
    recipe: document.reviewable[0],
    mappings: { [proposal.identity]: verified.record },
    actor: { role: "branch_manager", email: "gm@nac.test" },
  });
  expect(draft.ok).toBe(true);
  expect(draft.draft.blockers).toContain("missing_effective_version");
  const approval = evaluateDraftApprovalReadiness({
    draft: draft.draft,
    role: "branch_manager",
    branchIds: ["khobar"],
    branchId: "khobar",
    explicitApproval: { confirmed: true, role: "branch_manager", effectiveFrom: "2026-12-02" },
  });
  expect(approval.approved).toBe(false);
  expect(approval.consumptionEligible).toBe(false);

  const recovered = planEligibleKitchenConsumption({
    source: "recovered_evidence",
    recipe: { approved: false, catalogueItemId: "x", versionId: "v1", lines: [] },
    item: { id: "item-1", catalogueItemId: "x", quantity: 1 },
    triggerStatus: "preparing",
  });
  expect(recovered.post).toBe(false);
  expect(recovered.reason).toBe("recovered_evidence_unapproved");

  const synthetic = planEligibleKitchenConsumption({
    source: "synthetic_approved_fixture",
    recipe: {
      approved: true,
      consumptionSource: "synthetic_approved_fixture",
      catalogueItemId: "cat-1",
      versionId: "v-syn",
      lines: [{ ingredientId: UUID, quantity: "9", unit: "Gm", yieldPercent: 100, unitCostMinor: 10 }],
    },
    item: { id: "item-2", catalogueItemId: "cat-1", quantity: 1 },
    triggerStatus: "preparing",
  });
  expect(synthetic.post).toBe(true);
  expect(synthetic.movements).toHaveLength(1);
  expect(planEligibleKitchenConsumption({
    source: "unknown",
    recipe: {
      approved: true,
      catalogueItemId: "cat-1",
      versionId: "v-syn",
      lines: [{ ingredientId: UUID, quantity: "9", unit: "Gm", yieldPercent: 100, unitCostMinor: 10 }],
    },
    item: { id: "item-3", catalogueItemId: "cat-1", quantity: 1 },
    triggerStatus: "preparing",
  }).reason).toBe("consumption_source_untrusted");

  const stages = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "waiting" },
  ];
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista", handoffConfirmed: false }).ok).toBe(false);
  const handoff = recordAffogatoHandoff({ orderItemId: "item-2", role: "runner" });
  expect(handoff.ok).toBe(true);
  expect(preparationLabelWithHandoff(stages, handoff.handoff)).toBe("Ready for Bar");
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista", handoffConfirmed: true }).ok).toBe(true);

  const cost = classifyEvidenceCost({
    sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: "1.5", currency: null },
  });
  expect(cost.usableForOperationalFoodCost).toBe(false);
  const recipeCost = calculateRecipeEvidenceCost({
    lines: document.reviewable[0].lines,
    costByIngredient: { [proposal.identity]: { sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: "1.5" } } },
  });
  expect(recipeCost.operationalFoodCost).toBeNull();
  expect(foodCostPercentage({ foodCost: null, sellPrice: 39 })).toBeNull();

  const exceptions = classifyRecipeExceptions({
    document,
    lines: [...lines, { ...lines[0], observationKey: "line-missing", lineUnitStatus: "MISSING", recoveredLineUnit: null, lineUnitEvidence: [] }],
  });
  expect(workRequestForExceptions(exceptions)?.owner).toBe("Work");
});

test("shared hub evidence loads with pinned checksums", () => {
  const evidence = readAuthoritativeEvidence();
  if (evidence.ok) {
    expect(evidence.lines).toHaveLength(5039);
  } else {
    const packaged = loadEvidencePackage();
    expect(packaged.ok).toBe(true);
    expect(packaged.mode).toBe("packaged_review");
  }
  const packaged = loadEvidencePackage({ hubRoot: "/missing", packageDir: null, currentPointer: "staging/recipe-evidence/missing.json" });
  expect(packaged.ok).toBe(false);
});

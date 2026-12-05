/**
 * End-to-end: Evidence → Proposal → Verify → Draft → Cost → Affogato handoff.
 * Synthetic fixtures only. No production writes.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProposalStore } from "./proposalStore";
import { handleProposalRequest } from "./proposalApi";
import { applyExceptionCorrections } from "./exceptionCorrections";
import { buildRecipeReviewDocument } from "./recipeReview";
import { proposeRecipeDraftVersion, evaluateDraftApprovalReadiness } from "./recipeDraftVersion";
import { calculateRecipeEvidenceCost, classifyEvidenceCost } from "./costIntelligence";
import { createAffogatoHandoffStore } from "../../restaurant/service/affogatoHandoffStore";
import { canAdvanceAffogatoStage } from "../../restaurant/service/affogatoHandoff";
import { planEligibleKitchenConsumption } from "../../restaurant/inventory/consumptionEligibility";

const dir = mkdtempSync(join(tmpdir(), "nac-e2e-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("full manager workflow never activates recovered recipes", async () => {
  const packageDoc = {
    proposals: [{
      proposalId: "proposal:foodics_inventory_item:ice",
      identity: "foodics_inventory_item:ice",
      family: "ingredient",
      recordType: "foodics_inventory_item",
      nativeFoodicsId: "ice",
      name: "Ice cream",
      sku: "ICE-1",
      confidence: "high",
      ambiguousSku: false,
      usageCount: 3,
    }],
    ambiguousQueue: [{
      proposalId: "proposal:foodics_inventory_item:amb",
      identity: "foodics_inventory_item:amb",
      family: "ingredient",
      recordType: "foodics_inventory_item",
      nativeFoodicsId: "amb",
      name: "Ambiguous Sugar",
      sku: "SUG",
      confidence: "low",
      ambiguousSku: true,
      usageCount: 2,
    }],
  };
  const store = createProposalStore({ path: join(dir, "proposals.json") });
  store.seedFromPackage(packageDoc);

  const unauthorized = await handleProposalRequest(new Request("http://local/p", {
    method: "GET",
    headers: { authorization: "Bearer t" },
  }), {
    supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
    verifyToken: async () => ({ email: "waiter@nac.test" }),
    loadAccess: async () => ({ role: "waiter", branchIds: ["khobar"] }),
    store,
  });
  expect(unauthorized.status).toBe(403);

  const crossBranch = await handleProposalRequest(new Request("http://local/p", {
    method: "GET",
    headers: { authorization: "Bearer t" },
  }), {
    supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
    verifyToken: async () => ({ email: "gm@nac.test" }),
    loadAccess: async () => ({ role: "branch_manager", branchIds: ["riyadh"] }),
    store,
  });
  expect(crossBranch.status).toBe(403);

  const listed = await handleProposalRequest(new Request("http://local/p?status=proposed", {
    method: "GET",
    headers: { authorization: "Bearer t" },
  }), {
    supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
    verifyToken: async () => ({ email: "gm@nac.test" }),
    loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
    store,
  });
  expect(listed.status).toBe(200);
  expect(listed.body.rows).toHaveLength(1);

  const verify = await handleProposalRequest(new Request("http://local/p", {
    method: "POST",
    headers: { authorization: "Bearer t", "content-type": "application/json" },
    body: JSON.stringify({ action: "verify", proposalId: "proposal:foodics_inventory_item:ice" }),
  }), {
    supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
    verifyToken: async () => ({ email: "gm@nac.test" }),
    loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
    store,
  });
  expect(verify.status).toBe(200);
  expect(verify.body.record.active).toBe(false);
  expect(verify.body.record.id).toMatch(/^[0-9a-f-]{36}$/i);

  const concurrent = await Promise.all([
    handleProposalRequest(new Request("http://local/p", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: JSON.stringify({ action: "verify", proposalId: "proposal:foodics_inventory_item:ice" }),
    }), {
      supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
      verifyToken: async () => ({ email: "gm@nac.test" }),
      loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
      store,
    }),
    handleProposalRequest(new Request("http://local/p", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: JSON.stringify({
        action: "bulk",
        decision: "verify",
        proposalIds: ["proposal:foodics_inventory_item:amb"],
        confirmAmbiguous: false,
      }),
    }), {
      supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
      verifyToken: async () => ({ email: "gm@nac.test" }),
      loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
      store,
    }),
  ]);
  expect(concurrent[0].status).toBe(409);
  expect(concurrent[1].body.results[0].reason).toBe("ambiguous_sku");

  const corrected = applyExceptionCorrections({
    lines: [{
      parentIdentity: "foodics_product:aff",
      priorityTier: 0,
      observationKey: "aff-1",
      childFoodicsInventoryIdentity: "foodics_inventory_item:ice",
      observedQuantity: 1,
      lineUnitStatus: "MISSING",
      recoveredLineUnit: null,
      lineUnitEvidence: [],
      lineToStorageConversionStatus: "CONFLICTING",
      nacIngredientIdentityStatus: "VERIFIED",
      nacIngredientId: verify.body.record.id,
      sourceLineCostEvidenceIds: ["c1"],
      historicalPriceEvidenceIds: [],
    }],
    corrections: [
      {
        observationKey: "aff-1",
        field: "line_unit",
        value: "Pc",
        sourceFile: "oct.csv",
        sourceObservedOn: "2026-10-18",
        sourceSha256: "deadbeef",
        sourceRow: 1,
        verification: "VERIFIED_SOURCE",
      },
      {
        observationKey: "aff-1",
        field: "line_to_storage_factor",
        value: 1,
        sourceFile: "oct.csv",
        sourceObservedOn: "2026-10-18",
        sourceSha256: "deadbeef",
        sourceRow: 1,
        verification: "VERIFIED_SOURCE",
      },
    ],
  });
  expect(corrected.applied).toHaveLength(2);

  const document = buildRecipeReviewDocument({
    products: [{ recordType: "foodics_product", nativeId: "aff", name: "Affogato", sku: "sk-1175" }],
    placements: [{ foodicsProductIdentity: "foodics_product:aff" }],
    lines: corrected.lines,
  });
  expect(document.counts.reviewable).toBe(1);

  const recipe = document.reviewable[0];
  const draft = proposeRecipeDraftVersion({
    recipe,
    mappings: {
      "foodics_inventory_item:ice": {
        nacIngredientId: verify.body.record.id,
        humanCode: verify.body.record.humanCode,
      },
    },
    actor: { role: "branch_manager", email: "gm@nac.test" },
    effectiveFrom: "2026-12-02",
  });
  expect(draft.ok).toBe(true);
  expect(draft.draft.active).toBe(false);

  const approval = evaluateDraftApprovalReadiness({
    draft: draft.draft,
    role: "branch_manager",
    branchIds: ["khobar"],
    branchId: "khobar",
    explicitApproval: { confirmed: true, role: "branch_manager", effectiveFrom: "2026-12-02" },
  });
  expect(approval.executed).toBe(false);
  expect(approval.consumptionEligible).toBe(false);

  const classified = classifyEvidenceCost({
    sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 2.5, currency: "SAR" },
  });
  expect(classified.usableForOperationalFoodCost).toBe(false);
  const cost = calculateRecipeEvidenceCost({
    lines: recipe.lines,
    costByIngredient: {
      "foodics_inventory_item:ice": {
        sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 2.5, currency: "SAR" },
      },
    },
  });
  expect(cost.operationalFoodCost).toBeNull();
  expect(cost.historicalEstimateOnly).toBe(true);

  expect(planEligibleKitchenConsumption({
    source: "recovered_evidence",
    recipe: { approved: false, catalogueItemId: "x", versionId: "v1", lines: [] },
    item: { id: "oi-1", catalogueItemId: "x", quantity: 1 },
    triggerStatus: "preparing",
  }).post).toBe(false);

  const handoffs = createAffogatoHandoffStore(join(dir, "handoffs.json"));
  expect(handoffs.confirm({ orderItemId: "oi-1", role: "waiter" }).ok).toBe(false);
  const handoff = handoffs.confirm({ orderItemId: "oi-1", role: "runner" });
  expect(handoff.ok).toBe(true);
  expect(handoffs.confirm({ orderItemId: "oi-1", role: "runner" }).idempotent).toBe(true);
  const stages = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "waiting" },
  ];
  expect(canAdvanceAffogatoStage({
    stages,
    nextStation: "bar",
    role: "barista",
    handoffConfirmed: false,
  }).ok).toBe(false);
  expect(canAdvanceAffogatoStage({
    stages,
    nextStation: "bar",
    role: "barista",
    handoffConfirmed: true,
  }).ok).toBe(true);

  writeFileSync(join(dir, "audit-ok.txt"), "ok\n");
});

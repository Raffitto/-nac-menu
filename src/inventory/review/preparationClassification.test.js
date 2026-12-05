import React from "react";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import {
  applyManagerIngredientDecision,
  buildHighConfidenceIngredientProposals,
  buildTypedRecipeBridge,
  classifyInventoryEntity,
} from "./ingredientProposals";
import { createIngredientRegistry } from "./ingredientRegistry";
import { buildRecipeReviewDocument } from "./recipeReview";
import { createProposalStore } from "./proposalStore";
import { handleProposalRequest } from "./proposalApi";
import IngredientVerificationWorkspace from "./IngredientVerificationWorkspace";

function makeIngredient(overrides) {
  return {
    recordType: "foodics_inventory_item",
    nativeId: "inv-1",
    sku: "sk-1",
    name: "Item",
    foodicsIsProduct: false,
    inventoryIngredientUnitObserved: "Gm",
    inventoryStorageUnitObserved: "Kg",
    deletedAt: null,
    sourceFile: "foodics-inventory-items.json",
    sourceObservedAt: "2026-11-29",
    sourceSha256: "sha-inv",
    ...overrides,
  };
}

function makeLine(overrides) {
  return {
    parentIdentity: "foodics_product:p1",
    parentRecordType: "foodics_product",
    priorityTier: 0,
    observationKey: "obs-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:inv-1",
    childRecipeIdentity: null,
    observedQuantity: 10,
    lineUnitStatus: "DERIVABLE",
    recoveredLineUnit: "Gm",
    nativeLineUnit: null,
    lineUnitEvidence: [{ sourceFile: "sources/oct18.csv", sourceObservedOn: "2026-10-18", sourceRow: 2 }],
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1,
    lineToStorageNote: "ok",
    sourceLineCostEvidenceIds: ["c1"],
    historicalPriceEvidenceIds: [],
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    effectiveFrom: null,
    ...overrides,
  };
}

describe("Workstream A: preparation classification & dependency handling", () => {
  test("classifies raw ingredients, preparations/subrecipes, supplies, finished products, and unresolved entities without name/SKU guessing", () => {
    const ingredients = [
      // Raw ingredient used 3 times -> high confidence ingredient
      makeIngredient({ nativeId: "raw-1", sku: "sk-raw", name: "Olive Oil" }),
      // Preparation stored as foodics_inventory_item, linked via recipe-master typed record
      makeIngredient({ nativeId: "prep-1", sku: "sk-shared", name: "NAC-Cajun Chicken" }),
      // Unrelated foodics_inventory_item with NAC- prefix and NO recipe link -> stays raw_ingredient
      makeIngredient({ nativeId: "unused-nac", sku: "sk-unused", name: "NAC-Unexported Label" }),
      // Supply item (foodicsIsProduct: true)
      makeIngredient({ nativeId: "sup-1", sku: "sk-sup", name: "Takeaway Cup", foodicsIsProduct: true }),
      // Finished product accidentally placed in inventory feed
      makeIngredient({ recordType: "foodics_product", nativeId: "prod-9", sku: "sk-shared", name: "Halloumi Fries" }),
      // Deleted / unresolved entity
      makeIngredient({ nativeId: "del-1", sku: "sk-del", name: "Old Item", deletedAt: "2026-10-01T00:00:00Z" }),
    ];

    const recipes = [
      {
        recordType: "foodics_preparation",
        nativeId: "prep-1",
        identity: "foodics_preparation:prep-1",
        inventoryRecord: "foodics_inventory_item:prep-1",
        inventoryRecordPresent: true,
        observedIngredientLineCount: 2,
        sourceFile: "foodics-production-recipes.json",
        sourceObservedAt: "2026-11-29",
        sourceSha256: "sha-prep",
      },
    ];

    const lines = [
      makeLine({ observationKey: "l1", parentIdentity: "foodics_product:p1", childFoodicsInventoryIdentity: "foodics_inventory_item:raw-1" }),
      makeLine({ observationKey: "l2", parentIdentity: "foodics_product:p2", childFoodicsInventoryIdentity: "foodics_inventory_item:raw-1" }),
      makeLine({ observationKey: "l3", parentIdentity: "foodics_preparation:prep-1", parentRecordType: "foodics_preparation", childFoodicsInventoryIdentity: "foodics_inventory_item:raw-1" }),
      makeLine({ observationKey: "l4", parentIdentity: "foodics_product:p1", childFoodicsInventoryIdentity: "foodics_inventory_item:prep-1", childRecipeIdentity: "foodics_preparation:prep-1" }),
      makeLine({ observationKey: "l5", parentIdentity: "foodics_product:p1", childFoodicsInventoryIdentity: "foodics_inventory_item:sup-1" }),
    ];

    const result = buildHighConfidenceIngredientProposals({ ingredients, lines, recipes });
    const all = [...result.proposals, ...result.ambiguousQueue];
    const byId = new Map(all.map((row) => [row.identity, row]));

    expect(byId.get("foodics_inventory_item:raw-1")).toMatchObject({
      family: "ingredient",
      entityClassification: "raw_ingredient",
      linkedRecipeIdentity: null,
      confidence: "high",
      dependencies: {
        childLineCount: 0,
        usedByProductCount: 2,
        usedByPreparationCount: 1,
        isSharedIngredient: true,
      },
    });

    // Notice sk-shared appears on foodics_inventory_item:prep-1 AND foodics_product:prod-9:
    // bySku marks both ambiguousSku: true without merging their distinct typed identities,
    // and prep-1 is classified as preparation (not ingredient) with preserved original identity.
    expect(byId.get("foodics_inventory_item:prep-1")).toMatchObject({
      proposalId: "proposal:foodics_inventory_item:prep-1",
      family: "preparation",
      entityClassification: "preparation_or_subrecipe",
      linkedRecipeIdentity: "foodics_preparation:prep-1",
      recipeRecordType: "foodics_preparation",
      dependencies: {
        childLineCount: 2,
        usedByProductCount: 1,
      },
      provenance: { sourceFile: "foodics-inventory-items.json", sourceSha256: "sha-inv" },
      recipeProvenance: {
        recipeIdentity: "foodics_preparation:prep-1",
        recipeRecordType: "foodics_preparation",
        sourceFile: "foodics-production-recipes.json",
        sourceSha256: "sha-prep",
      },
    });

    // Unused NAC- item with no recipe record must NOT be classified as preparation from its name
    expect(byId.get("foodics_inventory_item:unused-nac")).toMatchObject({
      family: "ingredient",
      entityClassification: "raw_ingredient",
      linkedRecipeIdentity: null,
      confidence: "low",
    });

    expect(byId.get("foodics_inventory_item:sup-1")).toMatchObject({
      family: "supply",
      entityClassification: "supply",
      confidence: "medium",
    });

    expect(byId.get("foodics_product:prod-9")).toMatchObject({
      family: null,
      entityClassification: "finished_product",
      confidence: "none",
    });

    expect(byId.get("foodics_inventory_item:del-1")).toMatchObject({
      family: null,
      entityClassification: "unresolved_entity",
      confidence: "none",
    });

    // Finished products and unresolved entities must stay in ambiguousQueue and be blocked from verification
    expect(result.proposals.some((r) => r.identity === "foodics_product:prod-9")).toBe(false);
    expect(result.proposals.some((r) => r.identity === "foodics_inventory_item:del-1")).toBe(false);

    const registry = createIngredientRegistry();
    const actor = { role: "branch_manager", email: "gm@nac.test" };
    expect(applyManagerIngredientDecision({
      registry,
      proposal: byId.get("foodics_product:prod-9"),
      decision: { action: "verify", confirmAmbiguous: true, nacIngredientId: "id-prod" },
      actor,
    })).toMatchObject({ ok: false, reason: "identity_incomplete" });

    expect(applyManagerIngredientDecision({
      registry,
      proposal: byId.get("foodics_inventory_item:del-1"),
      decision: { action: "verify", confirmAmbiguous: true, nacIngredientId: "id-del" },
      actor,
    })).toMatchObject({ ok: false, reason: "identity_incomplete" });

    // Verifying prep-1 issues NAC-PR-0001 instead of NAC-I-0001
    const verifiedPrep = applyManagerIngredientDecision({
      registry,
      proposal: byId.get("foodics_inventory_item:prep-1"),
      decision: { action: "verify", confirmAmbiguous: true, nacIngredientId: "11111111-1111-4111-8111-111111111111" },
      actor,
    });
    expect(verifiedPrep.ok).toBe(true);
    expect(verifiedPrep.record).toMatchObject({
      family: "preparation",
      humanCode: "NAC-PR-0001",
      linkedRecipeIdentity: "foodics_preparation:prep-1",
      active: false,
    });
  });

  test("marks conflicting typed recipe bridges as unresolved_entity", () => {
    const bridge = buildTypedRecipeBridge({
      recipes: [
        {
          recordType: "foodics_preparation",
          nativeId: "x1",
          identity: "foodics_preparation:x1",
          inventoryRecord: "foodics_inventory_item:x1",
          inventoryRecordPresent: true,
        },
        {
          recordType: "foodics_other_recipe",
          nativeId: "x1",
          identity: "foodics_other_recipe:x1",
          inventoryRecord: "foodics_inventory_item:x1",
          inventoryRecordPresent: true,
        },
      ],
    });
    expect(classifyInventoryEntity(makeIngredient({ nativeId: "x1" }), bridge)).toMatchObject({
      entityClassification: "unresolved_entity",
      family: null,
    });
  });

  test("handles multi-level nested preparations, shared ingredients, bridged lines without childRecipeIdentity, and cycles", () => {
    const recipes = [
      {
        recordType: "foodics_preparation",
        nativeId: "prep-a",
        identity: "foodics_preparation:prep-a",
        inventoryRecord: "foodics_inventory_item:prep-a",
        inventoryRecordPresent: true,
      },
      {
        recordType: "foodics_other_recipe",
        nativeId: "prep-b",
        identity: "foodics_other_recipe:prep-b",
        inventoryRecord: "foodics_inventory_item:prep-b",
        inventoryRecordPresent: true,
      },
    ];
    const products = [
      { recordType: "foodics_product", nativeId: "p-ok", name: "Burger", sku: "sk-b" },
      { recordType: "foodics_product", nativeId: "p-blk", name: "Blocked Burger", sku: "sk-bb" },
      { recordType: "foodics_product", nativeId: "p-cyc", name: "Cyclic Item", sku: "sk-cyc" },
    ];
    const placements = [
      { foodicsProductIdentity: "foodics_product:p-ok" },
      { foodicsProductIdentity: "foodics_product:p-blk" },
      { foodicsProductIdentity: "foodics_product:p-cyc" },
    ];
    const lines = [
      // p-ok uses prep-a (note childRecipeIdentity is omitted and must resolve via recipes bridge) AND shared salt
      makeLine({
        parentIdentity: "foodics_product:p-ok",
        observationKey: "ok-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-a",
        childRecipeIdentity: null,
      }),
      makeLine({
        parentIdentity: "foodics_product:p-ok",
        observationKey: "ok-2",
        childFoodicsInventoryIdentity: "foodics_inventory_item:salt",
      }),
      // prep-a uses prep-b AND shared salt
      makeLine({
        parentIdentity: "foodics_preparation:prep-a",
        parentRecordType: "foodics_preparation",
        observationKey: "pa-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-b",
        childRecipeIdentity: "foodics_other_recipe:prep-b",
      }),
      makeLine({
        parentIdentity: "foodics_preparation:prep-a",
        parentRecordType: "foodics_preparation",
        observationKey: "pa-2",
        childFoodicsInventoryIdentity: "foodics_inventory_item:salt",
      }),
      // prep-b uses shared salt
      makeLine({
        parentIdentity: "foodics_other_recipe:prep-b",
        parentRecordType: "foodics_other_recipe",
        observationKey: "pb-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:salt",
      }),
      // p-blk uses prep-bad which has a nested missing_unit
      makeLine({
        parentIdentity: "foodics_product:p-blk",
        observationKey: "blk-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-bad",
        childRecipeIdentity: "foodics_preparation:prep-bad",
      }),
      makeLine({
        parentIdentity: "foodics_preparation:prep-bad",
        parentRecordType: "foodics_preparation",
        observationKey: "bad-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:missing-u",
        lineUnitStatus: "MISSING",
        recoveredLineUnit: null,
        lineUnitEvidence: [],
      }),
      // p-cyc uses prep-c1 -> prep-c2 -> prep-c1 (cycle)
      makeLine({
        parentIdentity: "foodics_product:p-cyc",
        observationKey: "cyc-root",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-c1",
        childRecipeIdentity: "foodics_preparation:prep-c1",
      }),
      makeLine({
        parentIdentity: "foodics_preparation:prep-c1",
        parentRecordType: "foodics_preparation",
        observationKey: "cyc-1",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-c2",
        childRecipeIdentity: "foodics_preparation:prep-c2",
      }),
      makeLine({
        parentIdentity: "foodics_preparation:prep-c2",
        parentRecordType: "foodics_preparation",
        observationKey: "cyc-2",
        childFoodicsInventoryIdentity: "foodics_inventory_item:prep-c1",
        childRecipeIdentity: "foodics_preparation:prep-c1",
      }),
    ];

    const doc = buildRecipeReviewDocument({ products, placements, lines, recipes });
    expect(doc.counts).toEqual({ catalogueRecipes: 3, reviewable: 1, blocked: 2 });

    const okRecipe = doc.reviewable[0];
    expect(okRecipe.productIdentity).toBe("foodics_product:p-ok");
    expect(okRecipe.nestedPreparations).toEqual([
      "foodics_other_recipe:prep-b",
      "foodics_preparation:prep-a",
    ]);
    expect(okRecipe.sharedIngredients).toEqual(["foodics_inventory_item:salt"]);
    expect(okRecipe.lines.find((l) => l.observationKey === "ok-1")).toMatchObject({
      lineKind: "preparation",
      childRecipeIdentity: "foodics_preparation:prep-a",
    });
    expect(okRecipe.lines.find((l) => l.observationKey === "ok-2")).toMatchObject({
      lineKind: "ingredient",
      childRecipeIdentity: null,
    });

    const blk = doc.blocked.find((r) => r.productIdentity === "foodics_product:p-blk");
    expect(blk.blockingReasons).toContain("missing_unit");
    expect(blk.nestedBlockers).toEqual([
      {
        observationKey: "bad-1",
        parentIdentity: "foodics_preparation:prep-bad",
        reason: "missing_unit",
      },
    ]);

    const cyc = doc.blocked.find((r) => r.productIdentity === "foodics_product:p-cyc");
    expect(cyc.reviewable).toBe(false);
    expect(cyc.blockingReasons).toContain("circular_preparation");
  });

  test("reconciles packaged 2026-12-02 staging proposals: all 129 foodics_preparation and 406 foodics_other_recipe are classified as preparation", () => {
    const packaged = JSON.parse(
      readFileSync("staging/recipe-evidence/2026-12-02/ingredient-proposals.json", "utf8"),
    );
    expect(packaged.counts).toMatchObject({
      proposals: 917,
      ambiguous: 755,
      preparations: 535,
      foodicsPreparations: 129,
      foodicsOtherRecipes: 406,
      rawIngredients: 1137,
      supplies: 0,
      finishedProducts: 0,
      unresolvedEntities: 0,
    });

    const all = [...packaged.proposals, ...packaged.ambiguousQueue];
    expect(all).toHaveLength(1672);

    const foodicsPreps = packaged.proposals.filter((r) => r.recipeRecordType === "foodics_preparation");
    expect(foodicsPreps).toHaveLength(129);
    expect(foodicsPreps.every((r) =>
      r.family === "preparation"
      && r.entityClassification === "preparation_or_subrecipe"
      && r.recordType === "foodics_inventory_item"
      && r.identity === `foodics_inventory_item:${r.nativeFoodicsId}`
      && r.linkedRecipeIdentity === `foodics_preparation:${r.nativeFoodicsId}`
      && r.active === false
      && r.provenance?.sourceFile === "foodics-inventory-items.json"
      && r.recipeProvenance?.sourceFile === "foodics-production-recipes.json")).toBe(true);

    // At least 11 preparations are nested exclusively inside other preparations (usedByProductCount === 0, usedByPreparationCount > 0)
    const nestedOnlyPreps = foodicsPreps.filter((r) =>
      r.dependencies.usedByProductCount === 0 && r.dependencies.usedByPreparationCount > 0);
    expect(nestedOnlyPreps.length).toBe(11);
  });

  test("proposalStore and proposalApi issue NAC-PR codes for preparations and support family filtering", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nac-prep-store-"));
    try {
      const store = createProposalStore({ path: join(dir, "state.json") });
      const packaged = JSON.parse(
        readFileSync("staging/recipe-evidence/2026-12-02/ingredient-proposals.json", "utf8"),
      );
      store.seedFromPackage(packaged);

      const prepList = store.list({ status: "proposed", family: "preparation" });
      expect(prepList.rows).toHaveLength(393); // 129 foodics_preparation + 264 used foodics_other_recipe

      const target = prepList.rows.find((r) => r.recipeRecordType === "foodics_preparation");
      const verified = store.decide({
        proposalId: target.proposalId,
        action: "verify",
        actor: { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] },
      });
      expect(verified.ok).toBe(true);
      expect(verified.record.family).toBe("preparation");
      expect(verified.record.humanCode).toBe("NAC-PR-0001");
      expect(verified.record.active).toBe(false);
      expect(store.mappings()[target.identity]).toMatchObject({
        humanCode: "NAC-PR-0001",
        family: "preparation",
        linkedRecipeIdentity: target.linkedRecipeIdentity,
        active: false,
      });

      const apiResp = await handleProposalRequest(
        new Request("http://local/ingredient-proposals?status=proposed&family=preparation", {
          method: "GET",
          headers: { authorization: "Bearer token" },
        }),
        {
          supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
          verifyToken: async () => ({ email: "gm@nac.test" }),
          loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
          store,
        },
      );
      expect(apiResp.status).toBe(200);
      expect(apiResp.body.rows).toHaveLength(392);
      expect(apiResp.body.rows.every((r) => r.family === "preparation")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("IngredientVerificationWorkspace renders preparation family and linked recipe identity", async () => {
    render(
      <IngredientVerificationWorkspace
        loadProposals={async () => ({
          ok: true,
          counts: { proposed: 1, ambiguous: 0, verified: 0, rejected: 0 },
          rows: [
            {
              proposalId: "proposal:foodics_inventory_item:prep-1",
              identity: "foodics_inventory_item:prep-1",
              family: "preparation",
              linkedRecipeIdentity: "foodics_preparation:prep-1",
              name: "NAC-Cajun Chicken",
              usageCount: 4,
              confidence: "high",
              ambiguousSku: false,
            },
          ],
          audit: [],
        })}
      />,
    );
    expect(await screen.findByText("NAC-Cajun Chicken")).toBeInTheDocument();
    expect(screen.getByText(/^preparation$/)).toBeInTheDocument();
    expect(screen.getByText("foodics_preparation:prep-1")).toBeInTheDocument();
  });
});

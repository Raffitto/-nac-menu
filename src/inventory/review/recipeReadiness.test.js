import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildVerifiedRegistryIndex,
  evaluateRecipeReadiness,
  findDependencyCycle,
  isNacUuid,
  parsePositiveQuantity,
} from "./recipeReadiness";
import { buildRecipeReviewDocument } from "./recipeReview";
import { evaluateDraftApprovalReadiness, proposeRecipeDraftVersion } from "./recipeDraftVersion";
import { createDraftVersionStore } from "./draftVersionStore";
import { handleDraftRequest } from "./draftApi";
import { loadEvidencePackage } from "./evidencePackage";
import { classifyEvidence003Rows, verifyEvidence003Package } from "./evidence003";

const ICE = "foodics_inventory_item:ice";
const SAUCE_PREP = "foodics_inventory_item:sauce";
const TOMATO = "foodics_inventory_item:tomato";
const ID_ICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_SAUCE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_TOMATO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ACTOR = { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] };

function regRow(identity, id, humanCode) {
  const [recordType, nativeFoodicsId] = identity.split(/:(.+)/);
  return { id, recordType, nativeFoodicsId, humanCode, mappingStatus: "verified_reference", active: false };
}

const REGISTRY = [
  regRow(ICE, ID_ICE, "NAC-I-0001"),
  regRow(SAUCE_PREP, ID_SAUCE, "NAC-PR-0001"),
  regRow(TOMATO, ID_TOMATO, "NAC-I-0002"),
];

function line(overrides = {}) {
  return {
    observationKey: "line-1",
    ingredientIdentity: ICE,
    quantity: 2,
    unit: "Pc",
    unitStatus: "DERIVABLE",
    conversionStatus: "DERIVABLE",
    ...overrides,
  };
}

function nestedRecipe(overrides = {}) {
  return {
    reviewable: true,
    recipeIdentity: "foodics_product:dish",
    productIdentity: "foodics_product:dish",
    productName: "Dish",
    graphComplete: true,
    lines: [line(), line({ observationKey: "line-2", ingredientIdentity: SAUCE_PREP, quantity: 30, unit: "Gm" })],
    nestedLines: [
      line({ observationKey: "n-1", parentIdentity: SAUCE_PREP, ingredientIdentity: TOMATO, quantity: 50, unit: "Gm" }),
    ],
    dependencies: [{ parentIdentity: "foodics_product:dish", childIdentity: SAUCE_PREP, observationKey: "line-2" }],
    ...overrides,
  };
}

const SAUCE_DEFINITION = { [SAUCE_PREP]: { effectiveFrom: "2026-12-02", finishedYield: { quantity: 1000, unit: "Gm" } } };

function codes(result) {
  return result.errors.map((row) => row.code);
}

describe("primitives", () => {
  test("only real UUIDs pass the identity check", () => {
    expect(isNacUuid(ID_ICE)).toBe(true);
    for (const bad of ["not-a-uuid", "", null, undefined, 7, "uuid-ice", `${ID_ICE}x`]) expect(isNacUuid(bad)).toBe(false);
  });

  test("quantities distinguish missing from invalid and never default", () => {
    expect(parsePositiveQuantity(null)).toBeNull();
    expect(parsePositiveQuantity(undefined)).toBeNull();
    expect(parsePositiveQuantity("")).toBeNull();
    expect(parsePositiveQuantity("  ")).toBeNull();
    for (const bad of [0, -1, "0", "-2", "abc", NaN, Infinity, true, [], {}]) expect(parsePositiveQuantity(bad)).toBe(false);
    expect(parsePositiveQuantity("0.25")).toBe(0.25);
    expect(parsePositiveQuantity(12)).toBe(12);
  });

  test("cycle search finds loops, self references and ignores diamonds", () => {
    const edge = (parentIdentity, childIdentity) => ({ parentIdentity, childIdentity });
    expect(findDependencyCycle([edge("a", "b"), edge("b", "a")], "a")).toEqual(["a", "b", "a"]);
    expect(findDependencyCycle([edge("a", "a")], "a")).toEqual(["a", "a"]);
    expect(findDependencyCycle([edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d")], "a")).toBeNull();
    expect(findDependencyCycle([edge("a", "b"), edge("b", "c"), edge("c", "b")], "a")).toEqual(["b", "c", "b"]);
    expect(findDependencyCycle([], "a")).toBeNull();
  });

  test("registry index drops unverified rows, bad ids and shared UUIDs", () => {
    const index = buildVerifiedRegistryIndex([
      regRow(ICE, ID_ICE, "NAC-I-0001"),
      { ...regRow(TOMATO, "not-a-uuid", "NAC-I-0002") },
      { ...regRow(SAUCE_PREP, ID_SAUCE, "NAC-PR-1"), mappingStatus: "proposed" },
      regRow("foodics_inventory_item:a", ID_TOMATO, "NAC-I-0003"),
      regRow("foodics_preparation:a", ID_TOMATO, "NAC-PR-0002"),
    ]);
    expect(index.get(ICE).id).toBe(ID_ICE);
    expect(index.has(TOMATO)).toBe(false);
    expect(index.has(SAUCE_PREP)).toBe(false);
    expect(index.get("foodics_inventory_item:a").collision).toBe(true);
    expect(index.get("foodics_preparation:a").collision).toBe(true);
  });
});

describe("defect 1: unverified ingredient ids are never accepted", () => {
  const simple = { reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, lines: [line()], nestedLines: [], dependencies: [] };

  test("a caller-supplied id with no registry record stays unresolved", () => {
    const proposed = proposeRecipeDraftVersion({
      recipe: simple,
      mappings: { [ICE]: { nacIngredientId: "not-a-uuid", humanCode: "NAC-I-0001" } },
      actor: ACTOR,
      effectiveFrom: "2026-12-02",
    });
    expect(proposed.ok).toBe(true);
    expect(proposed.draft.readiness).toBe("blocked");
    expect(proposed.draft.blockers).toContain("missing_nac_ingredient");
    expect(proposed.draft.lines[0]).toMatchObject({ nacIngredientId: null, mappingStatus: "unresolved" });
  });

  test("a well-formed but unregistered UUID is also rejected", () => {
    const proposed = proposeRecipeDraftVersion({
      recipe: simple,
      mappings: { [ICE]: { nacIngredientId: ID_ICE } },
      actor: ACTOR,
      effectiveFrom: "2026-12-02",
    });
    expect(proposed.draft.readiness).toBe("blocked");
    expect(proposed.draft.lines[0].nacIngredientId).toBeNull();
  });

  test("a recipe line that claims verification itself is not trusted", () => {
    const result = evaluateRecipeReadiness({
      recipe: { ...simple, lines: [line({ nacIngredientId: ID_ICE, mappingStatus: "verified" })] },
      effectiveFrom: "2026-12-02",
    });
    expect(result.ready).toBe(false);
    expect(codes(result)).toContain("missing_nac_ingredient");
  });

  test("a supplied id that disagrees with the registry is flagged, and the registry id is not substituted silently", () => {
    const result = evaluateRecipeReadiness({
      recipe: simple,
      registry: REGISTRY,
      mappings: { [ICE]: { nacIngredientId: ID_TOMATO } },
      effectiveFrom: "2026-12-02",
    });
    expect(result.ready).toBe(false);
    expect(codes(result)).toContain("invalid_nac_ingredient");
    expect(result.directLines[0].nacIngredientId).toBeNull();
  });

  test("two typed identities sharing one UUID block both lines", () => {
    const registry = [regRow(ICE, ID_ICE, "NAC-I-0001"), regRow("foodics_preparation:p", ID_ICE, "NAC-PR-0001")];
    const result = evaluateRecipeReadiness({ recipe: simple, registry, effectiveFrom: "2026-12-02" });
    expect(codes(result)).toContain("invalid_nac_ingredient");
  });

  test("a verified registry record makes the line identity ready and exposes the registry code", () => {
    const result = evaluateRecipeReadiness({ recipe: simple, registry: REGISTRY, effectiveFrom: "2026-12-02" });
    expect(result.ready).toBe(true);
    expect(result.readiness).toBe("ready_for_explicit_approval");
    expect(result.directLines[0]).toMatchObject({ nacIngredientId: ID_ICE, humanCode: "NAC-I-0001", mappingStatus: "verified" });
    expect(result).toMatchObject({ approved: false, operational: false, consumptionEligible: false });
  });

  test("a line without a typed ingredient identity can never be ready", () => {
    const result = evaluateRecipeReadiness({
      recipe: { ...simple, lines: [line({ ingredientIdentity: null })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
    });
    expect(result.ready).toBe(false);
    expect(result.errors[0].field).toBe("ingredientIdentity");
  });
});

describe("defect 2: nested lines are part of readiness", () => {
  test("a fully resolved nested graph with definitions is ready", () => {
    const result = evaluateRecipeReadiness({
      recipe: nestedRecipe(),
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      preparationDefinitions: SAUCE_DEFINITION,
    });
    expect(result.errors).toEqual([]);
    expect(result.nestedLines[0].nacIngredientId).toBe(ID_TOMATO);
  });

  test("an unverified nested ingredient blocks even when every direct line is verified", () => {
    const result = evaluateRecipeReadiness({
      recipe: nestedRecipe(),
      registry: REGISTRY.filter((row) => row.nativeFoodicsId !== "tomato"),
      effectiveFrom: "2026-12-02",
      preparationDefinitions: SAUCE_DEFINITION,
    });
    expect(result.ready).toBe(false);
    const nested = result.errors.filter((row) => row.scope === "nested");
    expect(nested).toHaveLength(1);
    expect(nested[0]).toMatchObject({ code: "missing_nac_ingredient", lineKey: "n-1", parentIdentity: SAUCE_PREP });
  });

  test.each([
    ["missing quantity", { quantity: null }, "quantity_missing"],
    ["missing unit", { unit: null, unitStatus: "MISSING" }, "missing_unit"],
    ["conflicting conversion", { conversionStatus: "CONFLICTING" }, "conversion_conflict"],
    ["unresolved conversion", { conversionStatus: "MISSING" }, "conversion_unresolved"],
  ])("a nested line with %s blocks the parent recipe", (_name, patch, code) => {
    const recipe = nestedRecipe({
      nestedLines: [line({ observationKey: "n-1", parentIdentity: SAUCE_PREP, ingredientIdentity: TOMATO, quantity: 50, unit: "Gm", ...patch })],
    });
    const result = evaluateRecipeReadiness({
      recipe,
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      preparationDefinitions: SAUCE_DEFINITION,
    });
    expect(result.ready).toBe(false);
    expect(result.errors.find((row) => row.code === code)).toMatchObject({ scope: "nested", lineKey: "n-1" });
  });

  test("a recipe document without the nested graph fails closed", () => {
    const { nestedLines, dependencies, graphComplete, ...legacy } = nestedRecipe();
    const result = evaluateRecipeReadiness({ recipe: legacy, registry: REGISTRY, effectiveFrom: "2026-12-02" });
    expect(result.ready).toBe(false);
    expect(codes(result)).toContain("nested_graph_unavailable");
  });

  test("nested preparations need an effective version and a finished yield, never a default", () => {
    const base = { recipe: nestedRecipe(), registry: REGISTRY, effectiveFrom: "2026-12-02" };
    expect(codes(evaluateRecipeReadiness(base))).toEqual(expect.arrayContaining(["nested_version_missing", "nested_yield_missing"]));
    const noYield = evaluateRecipeReadiness({
      ...base,
      preparationDefinitions: { [SAUCE_PREP]: { effectiveFrom: "2026-12-02" } },
    });
    expect(codes(noYield)).toEqual(["nested_yield_missing"]);
    const zeroYield = evaluateRecipeReadiness({
      ...base,
      preparationDefinitions: { [SAUCE_PREP]: { effectiveFrom: "2026-12-02", finishedYield: { quantity: 0, unit: "Gm" } } },
    });
    expect(codes(zeroYield)).toEqual(["nested_yield_missing"]);
    const noVersion = evaluateRecipeReadiness({
      ...base,
      preparationDefinitions: { [SAUCE_PREP]: { finishedYield: { quantity: 1000, unit: "Gm" } } },
    });
    expect(codes(noVersion)).toEqual(["nested_version_missing"]);
  });

  test("a stored draft is recomputed against nested lines when approval readiness is evaluated", () => {
    const draft = proposeRecipeDraftVersion({
      recipe: nestedRecipe(),
      registry: REGISTRY,
      actor: ACTOR,
      effectiveFrom: "2026-12-02",
      preparationDefinitions: SAUCE_DEFINITION,
    }).draft;
    expect(draft.readiness).toBe("ready_for_explicit_approval");
    const approval = (patch, registry) => evaluateDraftApprovalReadiness({
      draft: { ...draft, ...patch },
      role: "branch_manager",
      branchIds: ["khobar"],
      branchId: "khobar",
      explicitApproval: { confirmed: true, role: "branch_manager", effectiveFrom: "2026-12-02" },
      registry,
    });
    expect(approval({}, REGISTRY).permitted).toBe(true);
    expect(approval({}, REGISTRY)).toMatchObject({ executed: false, approved: false, consumptionEligible: false });
    const tampered = approval({ nestedLines: [{ ...draft.nestedLines[0], quantity: null }] }, REGISTRY);
    expect(tampered.permitted).toBe(false);
    expect(tampered.readinessErrors.map((row) => row.code)).toContain("quantity_missing");
    expect(approval({ nestedLines: [{ ...draft.nestedLines[0], mappingStatus: "unresolved", nacIngredientId: null }] }).permitted).toBe(false);
    expect(approval({ blockers: ["nested_yield_missing"] }).permitted).toBe(false);
  });
});

describe("defect 3: missing quantities stay missing", () => {
  const recipeWith = (patch) => ({ reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, lines: [line(patch)], nestedLines: [], dependencies: [] });

  test.each([
    ["null", null, "quantity_missing"],
    ["undefined", undefined, "quantity_missing"],
    ["empty string", "", "quantity_missing"],
    ["zero", 0, "quantity_invalid"],
    ["negative", -4, "quantity_invalid"],
    ["text", "five", "quantity_invalid"],
    ["NaN", NaN, "quantity_invalid"],
  ])("a %s quantity blocks readiness and is never coerced to 1", (_name, quantity, code) => {
    const result = evaluateRecipeReadiness({ recipe: recipeWith({ quantity }), registry: REGISTRY, effectiveFrom: "2026-12-02" });
    expect(result.ready).toBe(false);
    expect(codes(result)).toEqual([code]);
    expect(result.directLines[0].quantity).toBe(quantity);
    expect(result.errors[0].message).toEqual(expect.any(String));
    expect(result.errors[0].action).toEqual(expect.any(String));
  });

  test("the draft keeps the missing value visible and persists as a blocked draft", () => {
    const proposed = proposeRecipeDraftVersion({
      recipe: recipeWith({ quantity: undefined }),
      registry: REGISTRY,
      actor: ACTOR,
      effectiveFrom: "2026-12-02",
    });
    expect(proposed.ok).toBe(true);
    expect(proposed.draft).toMatchObject({ status: "draft", active: false, approved: false, readiness: "blocked" });
    expect(proposed.draft.lines[0].quantity).toBeUndefined();
  });
});

describe("defect 4: dependency validation is complete", () => {
  test("a self referencing preparation is a cycle", () => {
    const recipe = nestedRecipe({
      dependencies: [{ parentIdentity: "foodics_product:dish", childIdentity: SAUCE_PREP, observationKey: "line-2" },
        { parentIdentity: SAUCE_PREP, childIdentity: SAUCE_PREP, observationKey: "n-1" }],
    });
    const result = evaluateRecipeReadiness({ recipe, registry: REGISTRY, effectiveFrom: "2026-12-02", preparationDefinitions: SAUCE_DEFINITION });
    expect(result.ready).toBe(false);
    expect(result.errors.find((row) => row.code === "recipe_cycle").path).toEqual([SAUCE_PREP, SAUCE_PREP]);
  });

  test("an indirect cycle names the loop and a cycle back to the root is caught", () => {
    const edges = [
      { parentIdentity: "foodics_product:dish", childIdentity: SAUCE_PREP },
      { parentIdentity: SAUCE_PREP, childIdentity: "foodics_inventory_item:glaze" },
      { parentIdentity: "foodics_inventory_item:glaze", childIdentity: "foodics_product:dish" },
    ];
    const result = evaluateRecipeReadiness({
      recipe: nestedRecipe({ dependencies: edges }),
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      preparationDefinitions: SAUCE_DEFINITION,
    });
    const cycle = result.errors.find((row) => row.code === "recipe_cycle");
    expect(cycle.path[0]).toBe(cycle.path[cycle.path.length - 1]);
    expect(cycle.message).toMatch(/cycle/);
    expect(cycle.action).toEqual(expect.any(String));
  });

  test("a referenced preparation whose lines are absent is an unresolved dependency", () => {
    const recipe = nestedRecipe({ nestedLines: [] });
    const result = evaluateRecipeReadiness({ recipe, registry: REGISTRY, effectiveFrom: "2026-12-02", preparationDefinitions: SAUCE_DEFINITION });
    expect(result.ready).toBe(false);
    expect(codes(result)).toEqual(["nested_dependency_unresolved"]);
  });

  test("a recipe with no lines and a missing effective date is blocked with both reasons", () => {
    const result = evaluateRecipeReadiness({ recipe: { recipeIdentity: "foodics_product:empty", graphComplete: true, lines: [] }, registry: REGISTRY });
    expect(codes(result)).toEqual(expect.arrayContaining(["recipe_has_no_lines", "missing_effective_version"]));
    const badDate = evaluateRecipeReadiness({ recipe: nestedRecipe({ nestedLines: [], dependencies: [] }), registry: REGISTRY, effectiveFrom: "tomorrow" });
    expect(codes(badDate)).toContain("missing_effective_version");
  });
});

describe("blocked units, conversions and exception queues", () => {
  const base = { reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, nestedLines: [], dependencies: [] };

  test("units that are missing or only partially evidenced never become ready", () => {
    const missing = evaluateRecipeReadiness({
      recipe: { ...base, lines: [line({ unit: null, unitStatus: "MISSING" })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
    });
    expect(codes(missing)).toEqual(["missing_unit"]);
    const partial = evaluateRecipeReadiness({
      recipe: { ...base, lines: [line({ observationKey: "partial-1", unit: "Gm", unitStatus: "PARTIAL" })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
    });
    expect(codes(partial)).toContain("missing_unit");
  });

  test("a line in the partial-unit queue stays blocked even if its unit looks derivable", () => {
    const result = evaluateRecipeReadiness({
      recipe: { ...base, lines: [line({ observationKey: "partial-1" })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      exceptionQueues: { partialUnits: [{ observationKey: "partial-1" }], conversionConflicts: [] },
    });
    expect(codes(result)).toEqual(["unit_partial_historical"]);
  });

  test("a line in the conversion-conflict queue stays blocked and a CONFLICTING status always blocks", () => {
    const queued = evaluateRecipeReadiness({
      recipe: { ...base, lines: [line({ observationKey: "conf-1" })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      exceptionQueues: { partialUnits: [], conversionConflicts: ["conf-1"] },
    });
    expect(codes(queued)).toEqual(["conversion_conflict"]);
    const status = evaluateRecipeReadiness({
      recipe: { ...base, lines: [line({ conversionStatus: "CONFLICTING" })] },
      registry: REGISTRY,
      effectiveFrom: "2026-12-02",
      exceptionQueues: { partialUnits: [], conversionConflicts: [] },
    });
    expect(codes(status)).toEqual(["conversion_conflict"]);
  });

  test("recipes with blocked evidence are rejected as drafts with an actionable reason", () => {
    const proposed = proposeRecipeDraftVersion({ recipe: { ...base, reviewable: false, lines: [line()] }, registry: REGISTRY, actor: ACTOR });
    expect(proposed).toMatchObject({ ok: false, reason: "evidence_blocked", draft: null });
    expect(proposed.errors[0].action).toEqual(expect.any(String));
    expect(proposeRecipeDraftVersion({ recipe: { ...base, lines: [line()] }, registry: REGISTRY, actor: { role: "waiter" } }).reason).toBe("manager_required");
  });
});

describe("review document builder emits the nested graph", () => {
  const products = [{ recordType: "foodics_product", nativeId: "dish", name: "Dish", sku: "sk-1" }];
  const placements = [{ foodicsProductIdentity: "foodics_product:dish" }];
  function source(overrides) {
    return {
      parentIdentity: "foodics_product:dish",
      priorityTier: 0,
      observationKey: "k",
      childFoodicsInventoryIdentity: ICE,
      childRecipeIdentity: null,
      observedQuantity: 3,
      lineUnitStatus: "DERIVABLE",
      recoveredLineUnit: "Gm",
      lineUnitEvidence: [{ sourceFile: "f.csv", sourceRow: 1 }],
      lineToStorageConversionStatus: "DERIVABLE",
      lineToStorageFactor: 1,
      nacIngredientIdentityStatus: "MISSING",
      nacIngredientId: null,
      ...overrides,
    };
  }

  test("nested lines and dependency edges are included and carry their parent", () => {
    const document = buildRecipeReviewDocument({
      products,
      placements,
      lines: [
        source({ observationKey: "d1", childFoodicsInventoryIdentity: "foodics_inventory_item:prep" }),
        source({ observationKey: "n1", parentIdentity: "foodics_inventory_item:prep", priorityTier: 1 }),
      ],
    });
    const recipe = document.reviewable[0];
    expect(recipe.graphComplete).toBe(true);
    expect(recipe.nestedLines).toHaveLength(1);
    expect(recipe.nestedLines[0]).toMatchObject({ observationKey: "n1", parentIdentity: "foodics_inventory_item:prep", quantity: 3 });
    expect(recipe.dependencies).toEqual([{ parentIdentity: "foodics_product:dish", childIdentity: "foodics_inventory_item:prep", observationKey: "d1" }]);
  });

  test("a missing quantity anywhere in the graph blocks the recipe at review", () => {
    const document = buildRecipeReviewDocument({
      products,
      placements,
      lines: [
        source({ observationKey: "d1", childFoodicsInventoryIdentity: "foodics_inventory_item:prep" }),
        source({ observationKey: "n1", parentIdentity: "foodics_inventory_item:prep", observedQuantity: null }),
      ],
    });
    expect(document.counts).toEqual({ catalogueRecipes: 1, reviewable: 0, blocked: 1 });
    expect(document.blocked[0].blockingReasons).toContain("missing_quantity");
    const direct = buildRecipeReviewDocument({ products, placements, lines: [source({ observedQuantity: undefined })] });
    expect(direct.blocked[0].blockingReasons).toContain("missing_quantity");
  });

  test("a cyclic preparation graph is blocked and terminates", () => {
    const document = buildRecipeReviewDocument({
      products,
      placements,
      lines: [
        source({ observationKey: "d1", childFoodicsInventoryIdentity: "foodics_inventory_item:a" }),
        source({ observationKey: "a1", parentIdentity: "foodics_inventory_item:a", childFoodicsInventoryIdentity: "foodics_inventory_item:b" }),
        source({ observationKey: "b1", parentIdentity: "foodics_inventory_item:b", childFoodicsInventoryIdentity: "foodics_inventory_item:a" }),
      ],
    });
    expect(document.counts.reviewable).toBe(0);
    expect(document.blocked[0].blockingReasons).toContain("recipe_cycle");
    expect(document.blocked[0].dependencyCycle[0]).toBe(document.blocked[0].dependencyCycle.at(-1));
  });
});

describe("draft API and store persist blocked drafts with errors and use the verified registry", () => {
  const dir = mkdtempSync(join(tmpdir(), "nac-readiness-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function post(body, deps) {
    return handleDraftRequest(new Request("http://local/drafts", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: JSON.stringify(body),
    }), {
      supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
      verifyToken: async () => ({ email: "gm@nac.test" }),
      loadAccess: async () => ({ role: "branch_manager", branchIds: ["khobar"] }),
      loadExceptionQueues: () => null,
      ...deps,
    });
  }

  test("a forged mapping in the request body yields a persisted blocked draft with actionable errors", async () => {
    const store = createDraftVersionStore(join(dir, "forged.json"));
    const reply = await post({
      recipe: { reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, lines: [line()], nestedLines: [], dependencies: [] },
      mappings: { [ICE]: { nacIngredientId: "not-a-uuid", humanCode: "NAC-I-9999" } },
      effectiveFrom: "2026-12-02",
    }, { store, loadRegistry: () => [] });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ ok: true, readiness: "blocked", active: false, approved: false, consumptionEligible: false });
    expect(reply.body.errors[0]).toMatchObject({ code: "missing_nac_ingredient", ingredientIdentity: ICE });
    expect(reply.body.draft.approvalPermitted).toBe(false);
    expect(store.list().drafts).toHaveLength(1);
  });

  test("registry-backed identities with a complete nested graph reach readiness only after explicit definitions", async () => {
    const store = createDraftVersionStore(join(dir, "ready.json"));
    const reply = await post({
      recipe: nestedRecipe(),
      effectiveFrom: "2026-12-02",
    }, { store, loadRegistry: () => REGISTRY });
    expect(reply.body.readiness).toBe("blocked");
    expect(reply.body.draft.blockers).toEqual(expect.arrayContaining(["nested_version_missing", "nested_yield_missing"]));
    expect(reply.body.draft.approvalPermitted).toBe(false);
  });

  test("evidence 003 queues are passed through so queued lines stay blocked", async () => {
    const store = createDraftVersionStore(join(dir, "queues.json"));
    const reply = await post({
      recipe: { reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, lines: [line({ observationKey: "q-1" })], nestedLines: [], dependencies: [] },
      effectiveFrom: "2026-12-02",
    }, { store, loadRegistry: () => REGISTRY, loadExceptionQueues: () => ({ partialUnits: [{ observationKey: "q-1" }], conversionConflicts: [] }) });
    expect(reply.body.draft.blockers).toEqual(["unit_partial_historical"]);
  });

  test("a complete, registry-verified recipe persists as ready_for_explicit_approval but still inactive", async () => {
    const store = createDraftVersionStore(join(dir, "complete.json"));
    const reply = await post({
      recipe: { reviewable: true, recipeIdentity: "foodics_product:dish", graphComplete: true, lines: [line()], nestedLines: [], dependencies: [] },
      effectiveFrom: "2026-12-02",
    }, { store, loadRegistry: () => REGISTRY });
    expect(reply.body.readiness).toBe("ready_for_explicit_approval");
    expect(reply.body.draft).toMatchObject({ active: false, approved: false, consumptionEligible: false, approvalExecuted: false });
    expect(reply.body.approval.executed).toBe(false);
  });
});

const hubReady = existsSync("/Users/raffiazarian/Documents/NAC-OS-SHARED/recipes/integration/recipe-evidence-phase2-2026-11-30/line-completeness.jsonl");
(hubReady ? describe : describe.skip)("recovered Khobar evidence (shared hub)", () => {
  const evidence = hubReady ? loadEvidencePackage() : { ok: false };
  const document = evidence.ok && evidence.lines ? buildRecipeReviewDocument(evidence) : null;
  const recipes = document ? [...document.reviewable, ...document.blocked] : [];

  test("the graph now exposes all 454 reachable nested lines and every recipe is blocked without verified identities", () => {
    expect(document).not.toBeNull();
    const unique = new Set(recipes.flatMap((recipe) => recipe.nestedLines.map((row) => row.observationKey)));
    expect(unique.size).toBe(454);
    expect(recipes).toHaveLength(97);
    for (const recipe of recipes) {
      expect(recipe.graphComplete).toBe(true);
      const result = evaluateRecipeReadiness({ recipe, registry: [], effectiveFrom: "2026-12-02" });
      expect(result.ready).toBe(false);
      expect(result.blockers).toContain("missing_nac_ingredient");
    }
  });

  test("even with every typed identity verified, recovered recipes with preparations stay blocked and none is auto-approved", () => {
    const identities = new Set(recipes.flatMap((recipe) => [...recipe.lines, ...recipe.nestedLines].map((row) => row.ingredientIdentity)).filter(Boolean));
    let counter = 0;
    const registry = [...identities].map((identity) => {
      counter += 1;
      const hex = counter.toString(16).padStart(12, "0");
      return regRow(identity, `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`, `NAC-I-${counter}`);
    });
    const withNested = recipes.filter((recipe) => recipe.dependencies.length > 0);
    expect(withNested.length).toBeGreaterThan(0);
    for (const recipe of withNested) {
      const result = evaluateRecipeReadiness({ recipe, registry, effectiveFrom: "2026-12-02" });
      expect(result.ready).toBe(false);
      expect(result.blockers).toEqual(expect.arrayContaining(["nested_version_missing", "nested_yield_missing"]));
    }
    for (const recipe of recipes) {
      const result = evaluateRecipeReadiness({ recipe, registry, effectiveFrom: null });
      expect(result.ready).toBe(false);
      expect(result.approved).toBe(false);
    }
  });

  test("the 161 partial units and 17 conversion conflicts stay blocked wherever they appear", () => {
    const verified = verifyEvidence003Package();
    expect(verified.ok).toBe(true);
    const queues = classifyEvidence003Rows(verified);
    expect(queues.partialUnits).toHaveLength(161);
    expect(queues.conversionConflicts).toHaveLength(17);
    for (const kind of ["partialUnits", "conversionConflicts"]) {
      const expectedCode = kind === "partialUnits" ? "unit_partial_historical" : "conversion_conflict";
      for (const row of queues[kind]) {
        const result = evaluateRecipeReadiness({
          recipe: {
            recipeIdentity: "foodics_product:probe",
            graphComplete: true,
            nestedLines: [],
            dependencies: [],
            lines: [line({ observationKey: row.observationKey, ingredientIdentity: row.typedChildFoodicsIdentity })],
          },
          registry: [regRow(row.typedChildFoodicsIdentity, ID_ICE, "NAC-I-0001")],
          effectiveFrom: "2026-12-02",
          exceptionQueues: { partialUnits: queues.partialUnits, conversionConflicts: queues.conversionConflicts },
        });
        expect(result.ready).toBe(false);
        expect(result.blockers).toContain(expectedCode);
      }
    }
  });
});

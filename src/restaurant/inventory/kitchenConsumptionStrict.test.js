import { planKitchenConsumption } from "./kitchenConsumption";
import { planEligibleKitchenConsumption } from "./consumptionEligibility";

const item = { id: "item-1", catalogueItemId: "dish", quantity: 1, modifierIds: [] };

function parent(preparations, lines = [{ ingredientId: "ing-a", quantity: "10", unit: "Gm", yieldPercent: 100 }]) {
  return { catalogueItemId: "dish", versionId: "dish-v1", approved: true, lines, preparations };
}

const sauce = {
  catalogueItemId: "prep",
  versionId: "sauce-v1",
  approved: true,
  lines: [{ ingredientId: "ing-tomato", quantity: "5", unit: "Gm", yieldPercent: 100 }],
};

function plan(recipe, book = { "sauce-v1": sauce }) {
  return planKitchenConsumption({ item, recipe, recipeBook: book, triggerStatus: "accepted" });
}

test("a nested preparation with no quantity is rejected instead of defaulting to 1", () => {
  const result = plan(parent([{ recipeVersionId: "sauce-v1" }]));
  expect(result).toMatchObject({ post: false, reason: "recipe_prep_quantity_missing", movements: [] });
  expect(result.errors[0]).toMatchObject({ code: "recipe_prep_quantity_missing", preparationVersionId: "sauce-v1" });
  expect(result.errors[0].message).toMatch(/not defaulted/);
});

test.each([
  ["null", null],
  ["empty", ""],
  ["whitespace", "  "],
])("a %s preparation quantity is missing, not 1", (_name, quantity) => {
  expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity }])).reason).toBe("recipe_prep_quantity_missing");
});

test.each([["zero", "0"], ["negative", "-1"], ["text", "two"], ["NaN", NaN], ["exponent", 1e-7]])(
  "a %s preparation quantity is invalid",
  (_name, quantity) => {
    expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity }])).reason).toBe("recipe_quantity_invalid");
  },
);

test("a line with no yield is rejected instead of defaulting to 100", () => {
  const recipe = parent([], [{ ingredientId: "ing-a", quantity: "10", unit: "Gm" }]);
  const result = plan(recipe);
  expect(result).toMatchObject({ post: false, reason: "recipe_yield_missing" });
  expect(result.errors[0].field).toBe("yieldPercent");
});

test("a nested line with no quantity or no yield is rejected through the parent", () => {
  const noQuantity = { ...sauce, lines: [{ ingredientId: "ing-tomato", unit: "Gm", yieldPercent: 100 }] };
  expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity: "1" }]), { "sauce-v1": noQuantity }).reason).toBe("recipe_quantity_missing");
  const noYield = { ...sauce, lines: [{ ingredientId: "ing-tomato", quantity: "5", unit: "Gm" }] };
  expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity: "1" }]), { "sauce-v1": noYield }).reason).toBe("recipe_yield_missing");
});

test.each([["zero", 0], ["negative", "-3"], ["text", "x"]])("a %s line quantity or yield is invalid", (_name, value) => {
  const badQuantity = parent([], [{ ingredientId: "ing-a", quantity: value, unit: "Gm", yieldPercent: 100 }]);
  expect(plan(badQuantity).reason).toBe("recipe_quantity_invalid");
  const badYield = parent([], [{ ingredientId: "ing-a", quantity: "10", unit: "Gm", yieldPercent: value }]);
  expect(plan(badYield).reason).toBe("recipe_yield_invalid");
});

test("the reviewer's synthetic case no longer plans a 5 Gm movement", () => {
  const result = plan(parent([{ recipeVersionId: "sauce-v1" }], [{ ingredientId: "ing-a", quantity: "10", unit: "Gm", yieldPercent: 100 }]));
  expect(result.post).toBe(false);
  expect(result.movements).toEqual([]);
});

test("a preparation reference without a version, or missing from the book, is not planned", () => {
  expect(plan(parent([{ quantity: "1" }])).reason).toBe("recipe_dependency_unresolved");
  expect(plan(parent([{ recipeVersionId: "ghost-v1", quantity: "1" }]), {}).reason).toBe("recipe_not_approved");
  expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity: "1" }]), { "sauce-v1": { ...sauce, approved: false } }).reason).toBe("recipe_not_approved");
});

test("cyclic and versionless preparation graphs are rejected", () => {
  const a = { catalogueItemId: "a", versionId: "a-v1", approved: true, lines: [], preparations: [{ recipeVersionId: "b-v1", quantity: "1" }] };
  const b = { catalogueItemId: "b", versionId: "b-v1", approved: true, lines: [], preparations: [{ recipeVersionId: "a-v1", quantity: "1" }] };
  const result = plan(parent([{ recipeVersionId: "a-v1", quantity: "1" }]), { "a-v1": a, "b-v1": b });
  expect(result).toMatchObject({ post: false, reason: "recipe_cycle" });
  const self = { ...a, preparations: [{ recipeVersionId: "a-v1", quantity: "1" }] };
  expect(plan(parent([{ recipeVersionId: "a-v1", quantity: "1" }]), { "a-v1": self }).reason).toBe("recipe_cycle");
  const versionless = { ...sauce, versionId: undefined };
  expect(plan(parent([{ recipeVersionId: "sauce-v1", quantity: "1" }]), { "sauce-v1": versionless }).reason).toBe("recipe_version_missing");
});

test("a diamond of shared preparations is not mistaken for a cycle", () => {
  const shared = { catalogueItemId: "s", versionId: "shared-v1", approved: true, lines: [{ ingredientId: "ing-s", quantity: "1", unit: "Gm", yieldPercent: 100 }] };
  const left = { catalogueItemId: "l", versionId: "left-v1", approved: true, lines: [], preparations: [{ recipeVersionId: "shared-v1", quantity: "1" }] };
  const right = { catalogueItemId: "r", versionId: "right-v1", approved: true, lines: [], preparations: [{ recipeVersionId: "shared-v1", quantity: "2" }] };
  const result = plan(
    parent([{ recipeVersionId: "left-v1", quantity: "1" }, { recipeVersionId: "right-v1", quantity: "1" }]),
    { "left-v1": left, "right-v1": right, "shared-v1": shared },
  );
  expect(result.post).toBe(true);
  expect(result.movements.find((row) => row.ingredientId === "ing-s").quantity).toBe("3");
});

test("explicit complete values still plan, scale by portions and apply the stated yield", () => {
  const recipe = parent([{ recipeVersionId: "sauce-v1", quantity: "2" }], [{ ingredientId: "ing-a", quantity: "10", unit: "Gm", yieldPercent: 50 }]);
  const result = planKitchenConsumption({ item: { ...item, quantity: 2 }, recipe, recipeBook: { "sauce-v1": sauce }, triggerStatus: "accepted" });
  expect(result.post).toBe(true);
  const byId = Object.fromEntries(result.movements.map((row) => [row.ingredientId, Number(row.quantity)]));
  expect(byId).toEqual({ "ing-a": 40, "ing-tomato": 20 });
});

test("cancellation of a recipe with incomplete nesting also refuses to plan a reversal", () => {
  const result = planKitchenConsumption({
    item,
    recipe: parent([{ recipeVersionId: "sauce-v1" }]),
    recipeBook: { "sauce-v1": sauce },
    triggerStatus: "cancelled",
    priorKeys: ["consume:item-1:dish-v1"],
  });
  expect(result).toMatchObject({ post: false, reason: "recipe_prep_quantity_missing" });
});

test("the eligibility gate surfaces the strict reason and detail for an approved synthetic fixture", () => {
  const result = planEligibleKitchenConsumption({
    source: "synthetic_approved_fixture",
    recipe: parent([{ recipeVersionId: "sauce-v1" }]),
    recipeBook: { "sauce-v1": sauce },
    item,
    triggerStatus: "accepted",
  });
  expect(result.post).toBe(false);
  expect(result.reason).toBe("recipe_prep_quantity_missing");
  expect(result.errors).toHaveLength(1);
});

test("recovered evidence stays ineligible regardless of completeness", () => {
  const complete = parent([{ recipeVersionId: "sauce-v1", quantity: "1" }]);
  expect(planEligibleKitchenConsumption({ source: "recovered_evidence", recipe: complete, recipeBook: { "sauce-v1": sauce }, item, triggerStatus: "accepted" }))
    .toMatchObject({ post: false, reason: "recovered_evidence_unapproved" });
});

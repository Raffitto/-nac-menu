import {
  adaptHistoricalPriceObservation,
  classifyEvidenceCost,
  calculateRecipeEvidenceCost,
  nestedPreparationCost,
  foodCostPercentage,
  validateApprovedCurrentCost,
} from "./costIntelligence";

test("historical costs never become approved current costs", () => {
  const classified = classifyEvidenceCost({
    sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 4, currency: "SAR" },
  });
  expect(classified.usableForOperationalFoodCost).toBe(false);
  expect(nestedPreparationCost({
    childCosts: [
      { sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 2 } },
      { historicalPrice: { status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION", price: 3 } },
    ],
  }).operationalFoodCost).toBeNull();
  expect(foodCostPercentage({ foodCost: null, sellPrice: 40 })).toBeNull();
  expect(calculateRecipeEvidenceCost({
    lines: [{ observationKey: "1", ingredientIdentity: "a", quantity: 2 }],
    costByIngredient: { a: { sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 1.5 } } },
  }).operationalFoodCost).toBeNull();
});

describe("costIntelligence safety, validation, and zero vs null semantics", () => {
  const validApproved = (overrides = {}) => ({
    status: "APPROVED_CURRENT_COST",
    approved: true,
    unitCost: 12,
    unit: "kilogram",
    currency: "SAR",
    branchId: "khobar",
    effectiveFrom: "2026-10-01",
    approvedBy: "finance-admin",
    ...overrides,
  });

  test("adapts Phase 2 historical-price-observations.jsonl records without promoting them", () => {
    const adapted = adaptHistoricalPriceObservation({
      inventoryIdentity: "foodics_inventory_item:1",
      priceEvidenceId: "pe-1",
      preVatUnitPrice: 28.5,
      priceUnit: "kg",
      currency: "SAR",
      purchaseDate: "2026-06-15",
      status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION",
    });
    expect(adapted).toMatchObject({
      status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION",
      price: "28.5",
      priceUnit: "kg",
      normalizedPriceUnit: "kilogram",
      currency: "SAR",
      purchaseDate: "2026-06-15",
      priceEvidenceId: "pe-1",
    });

    const classified = classifyEvidenceCost({ historicalPrice: adapted }, { lineUnit: "g" });
    expect(classified.class).toBe("historical_purchase");
    expect(classified.usableForOperationalFoodCost).toBe(false);

    expect(adaptHistoricalPriceObservation({ status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION", preVatUnitPrice: -5, priceUnit: "kg" })).toBeNull();
    expect(adaptHistoricalPriceObservation({ status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION", preVatUnitPrice: Number.NaN, priceUnit: "kg" })).toBeNull();
  });

  test("rejects non-finite, negative, unapproved, non-khobar, and mismatched approved costs", () => {
    expect(validateApprovedCurrentCost(-2).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ unitCost: -1 })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ unitCost: Number.NaN })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ unitCost: Infinity })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ unitCost: "n/a" })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ approved: false })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ status: "VERIFIED_HISTORICAL_PRICE_OBSERVATION" })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ approvedBy: null })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ branchId: "riyadh" }), { branchId: "khobar" }).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ currency: "USD" })).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ effectiveFrom: "2026-12-20" }), { asOfDate: "2026-12-02" }).ok).toBe(false);
    expect(validateApprovedCurrentCost(validApproved({ unit: "litre" }), { lineUnit: "gram" }).ok).toBe(false);

    const invalidClassified = classifyEvidenceCost({
      approvedCurrentCost: validApproved({ unitCost: -4 }),
    });
    expect(invalidClassified).toMatchObject({
      class: "invalid_approved_cost",
      value: null,
      usableForOperationalFoodCost: false,
    });
  });

  test("distinguishes verified zero cost from unavailable/missing cost", () => {
    const zeroApproved = validApproved({ unitCost: 0, unit: "gram" });
    const result = calculateRecipeEvidenceCost({
      branchId: "khobar",
      lines: [{ observationKey: "k1", ingredientIdentity: "water", quantity: 100, unit: "g", mappingStatus: "verified" }],
      costByIngredient: { water: { approvedCurrentCost: zeroApproved } },
    });
    expect(result.operationalFoodCost).toBe(0);
    expect(result.missingCosts).toBe(0);

    const empty = calculateRecipeEvidenceCost({ branchId: "khobar", lines: [] });
    expect(empty.operationalFoodCost).toBeNull();
    expect(empty.reason).toBe("empty_recipe_lines");
  });

  test("converts compatible metric units, rejects incompatible units, and respects branch and mapping blocks", () => {
    const valid = calculateRecipeEvidenceCost({
      branchId: "khobar",
      lines: [
        { observationKey: "k1", ingredientIdentity: "flour", quantity: 250, unit: "g", mappingStatus: "verified" },
      ],
      costByIngredient: {
        flour: { approvedCurrentCost: validApproved({ unitCost: 20, unit: "kilogram" }) },
      },
    });
    expect(valid.operationalFoodCost).toBe(5);
    expect(valid.currency).toBe("SAR");

    const incompatible = calculateRecipeEvidenceCost({
      branchId: "khobar",
      lines: [
        { observationKey: "k1", ingredientIdentity: "milk", quantity: 100, unit: "ml", mappingStatus: "verified" },
      ],
      costByIngredient: {
        milk: { approvedCurrentCost: validApproved({ unitCost: 20, unit: "kilogram" }) },
      },
    });
    expect(incompatible.operationalFoodCost).toBeNull();
    expect(incompatible.detail).toEqual(expect.arrayContaining([
      expect.objectContaining({ observationKey: "k1", class: "invalid_approved_cost" }),
    ]));

    const unmapped = calculateRecipeEvidenceCost({
      branchId: "khobar",
      lines: [
        { observationKey: "k1", ingredientIdentity: "unknown", quantity: 1, unit: "kg", mappingStatus: "unresolved" },
      ],
      costByIngredient: {
        unknown: { approvedCurrentCost: validApproved({ unitCost: 10, unit: "kilogram" }) },
      },
    });
    expect(unmapped.operationalFoodCost).toBeNull();
    expect(unmapped.detail[0].reason).toBe("unresolved_ingredient_mapping");

    const riyadh = calculateRecipeEvidenceCost({
      branchId: "riyadh",
      lines: [{ observationKey: "k1", ingredientIdentity: "flour", quantity: 1, unit: "kg", mappingStatus: "verified" }],
      costByIngredient: { flour: { approvedCurrentCost: validApproved() } },
    });
    expect(riyadh.operationalFoodCost).toBeNull();
    expect(riyadh.reason).toBe("branch_isolated");
  });

  test("rejects division by zero, invalid quantities, nested blockers, and invalid foodCostPercentage inputs", () => {
    expect(foodCostPercentage({ foodCost: 10, sellPrice: 0 })).toBeNull();
    expect(foodCostPercentage({ foodCost: 10, sellPrice: -5 })).toBeNull();
    expect(foodCostPercentage({ foodCost: -1, sellPrice: 40 })).toBeNull();
    expect(foodCostPercentage({ foodCost: Number.NaN, sellPrice: 40 })).toBeNull();
    expect(foodCostPercentage({ foodCost: 10, sellPrice: Infinity })).toBeNull();
    expect(foodCostPercentage({ foodCost: 0, sellPrice: 40 })).toBe(0);

    const nestedZeroYield = nestedPreparationCost({
      branchId: "khobar",
      yieldPercent: 0,
      childCosts: [{ approvedCurrentCost: validApproved({ unitCost: 10, unit: "kilogram" }), quantity: 1, unit: "kg" }],
    });
    expect(nestedZeroYield.operationalFoodCost).toBeNull();
    expect(nestedZeroYield.reason).toBe("invalid_yield");

    const nestedEmpty = nestedPreparationCost({ branchId: "khobar", childCosts: [] });
    expect(nestedEmpty.operationalFoodCost).toBeNull();

    const blockedNestedRecipe = calculateRecipeEvidenceCost({
      branchId: "khobar",
      nestedBlockers: ["missing_nested_recipe"],
      lines: [{ observationKey: "k1", ingredientIdentity: "flour", quantity: 1, unit: "kg", mappingStatus: "verified" }],
      costByIngredient: { flour: { approvedCurrentCost: validApproved({ unitCost: 10, unit: "kilogram" }) } },
    });
    expect(blockedNestedRecipe.operationalFoodCost).toBeNull();
    expect(blockedNestedRecipe.blockedByNested).toBe(true);
  });
});

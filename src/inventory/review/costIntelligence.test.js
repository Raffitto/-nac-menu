import { classifyEvidenceCost, calculateRecipeEvidenceCost, nestedPreparationCost, foodCostPercentage } from "./costIntelligence";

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

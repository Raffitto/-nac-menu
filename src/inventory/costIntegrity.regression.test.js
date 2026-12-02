import { COST_TRUST, formatSar, isTrustedProductCost } from "./costTrust";
import { scaleStoredRecipeQuantity } from "./intelligence/consumptionEvidence";
import {
  adaptHistoricalPriceObservation,
  calculateRecipeEvidenceCost,
  classifyEvidenceCost,
  foodCostPercentage,
  nestedPreparationCost,
} from "./review/costIntelligence";

describe("costTrust UI helpers distinguish verified zero from missing/invalid", () => {
  test("isTrustedProductCost accepts 0 only when TRUSTED and profitabilityAvailable", () => {
    expect(isTrustedProductCost({
      costPerSoldPortion: 0,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(true);

    expect(isTrustedProductCost({
      costPerSoldPortion: null,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);

    expect(isTrustedProductCost({
      costPerSoldPortion: "",
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);

    expect(isTrustedProductCost({
      costPerSoldPortion: false,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);

    expect(isTrustedProductCost({
      costPerSoldPortion: -1,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);

    expect(isTrustedProductCost({
      costPerSoldPortion: Number.NaN,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);

    expect(isTrustedProductCost({
      costPerSoldPortion: Infinity,
      costTrustStatus: COST_TRUST.TRUSTED,
      profitabilityAvailable: true,
    })).toBe(false);
  });

  test("formatSar renders 0.00 and rejects invalid, boolean, object, and non-finite inputs", () => {
    expect(formatSar(0)).toBe("SAR 0.00");
    expect(formatSar("0")).toBe("SAR 0.00");
    expect(formatSar(null)).toBe("Unavailable");
    expect(formatSar("")).toBe("Unavailable");
    expect(formatSar(false)).toBe("Unavailable");
    expect(formatSar({})).toBe("Unavailable");
    expect(formatSar(Number.NaN)).toBe("Unavailable");
    expect(formatSar(Infinity)).toBe("Unavailable");
    expect(formatSar(-Infinity)).toBe("Unavailable");
  });
});

describe("consumptionEvidence recipe scaling guards", () => {
  test("scales valid stored recipe quantities and rejects zero/missing outputQuantity or negative inputs", () => {
    expect(scaleStoredRecipeQuantity("4", "2", "10")).toBe("20");
    expect(() => scaleStoredRecipeQuantity("4", "0", "10")).toThrow(/positive/);
    expect(() => scaleStoredRecipeQuantity("4", null, "10")).toThrow(/positive/);
    expect(() => scaleStoredRecipeQuantity("-1", "1", "10")).toThrow(/negative/);
    expect(() => scaleStoredRecipeQuantity("1", "1", "-10")).toThrow(/negative/);
  });
});

describe("Evidence 003 / Phase 2 costing pipeline regression", () => {
  test("blocked conversions, historical observations, and source line costs never yield operational food cost", () => {
    const historical = adaptHistoricalPriceObservation({
      inventoryIdentity: "foodics_inventory_item:tabasco",
      priceEvidenceId: "pe-tabasco",
      preVatUnitPrice: 18,
      priceUnit: "each",
      currency: "SAR",
      purchaseDate: "2026-07-01",
    });

    const classified = classifyEvidenceCost(
      {
        historicalPrice: historical,
        sourceLineCost: { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: 2.5, currency: "SAR" },
      },
      { lineUnit: "Ml", branchId: "khobar" },
    );
    expect(classified.usableForOperationalFoodCost).toBe(false);

    const recipeResult = calculateRecipeEvidenceCost({
      branchId: "khobar",
      lines: [
        {
          observationKey: "obs-tabasco",
          ingredientIdentity: "foodics_inventory_item:tabasco",
          quantity: 5,
          unit: "Ml",
          unitStatus: "CONFIRMED",
          conversionStatus: "MISSING_CONVERSION",
          mappingStatus: "verified",
        },
      ],
      costByIngredient: {
        "foodics_inventory_item:tabasco": { historicalPrice: historical },
      },
    });
    expect(recipeResult.operationalFoodCost).toBeNull();
    expect(recipeResult.detail).toEqual(expect.arrayContaining([
      expect.objectContaining({ observationKey: "obs-tabasco", class: "invalid_unit_or_conversion" }),
    ]));
    expect(foodCostPercentage({ foodCost: recipeResult.operationalFoodCost, sellPrice: 55 })).toBeNull();

    const approvedPrep = nestedPreparationCost({
      branchId: "khobar",
      outputQuantity: 1000,
      yieldPercent: 80,
      childCosts: [
        {
          quantity: 400,
          unit: "g",
          approvedCurrentCost: {
            status: "APPROVED_CURRENT_COST",
            approved: true,
            unitCost: 20,
            unit: "kilogram",
            currency: "SAR",
            branchId: "khobar",
            effectiveFrom: "2026-10-01",
            approvedBy: "finance-admin",
          },
        },
      ],
    });
    expect(approvedPrep.operationalFoodCost).toBeCloseTo(0.01, 6);
    const perBatchPrep = nestedPreparationCost({
      branchId: "khobar",
      outputQuantity: 1,
      yieldPercent: 80,
      childCosts: [
        {
          quantity: 400,
          unit: "g",
          approvedCurrentCost: {
            status: "APPROVED_CURRENT_COST",
            approved: true,
            unitCost: 20,
            unit: "kilogram",
            currency: "SAR",
            branchId: "khobar",
            effectiveFrom: "2026-10-01",
            approvedBy: "finance-admin",
          },
        },
      ],
    });
    expect(perBatchPrep.operationalFoodCost).toBe(10);
  });
});

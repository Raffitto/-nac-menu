/**
 * Read-only bridge from recovered Foodics evidence to existing NAC identities.
 * Identity is (record type, native id). SKU never merges two records.
 * This module does not approve recipes or write operational tables.
 */

function identityOf(row) {
  return `${row.recordType}:${row.nativeId}`;
}

function sorted(values) {
  return [...values].sort();
}

export function buildRecipeEvidenceDryRun({
  products = [],
  ingredients = [],
  recipes = [],
  lines = [],
  modifiers = [],
  placements = [],
  staging = {},
  phase2 = null,
} = {}) {
  const identities = new Map();
  const duplicateNativeIds = [];
  function claim(row) {
    const key = identityOf(row);
    if (identities.has(key)) duplicateNativeIds.push(key);
    else identities.set(key, row);
  }
  products.forEach(claim);
  ingredients.forEach(claim);
  recipes.forEach(claim);

  const bySku = new Map();
  for (const row of [...products, ...ingredients, ...recipes]) {
    if (!row.sku) continue;
    const list = bySku.get(row.sku) || [];
    list.push(identityOf(row));
    bySku.set(row.sku, list);
  }
  const duplicateSkus = [...bySku.entries()]
    .map(([sku, ids]) => ({ sku, identities: sorted(new Set(ids)) }))
    .filter((row) => row.identities.length > 1)
    .sort((left, right) => left.sku.localeCompare(right.sku));

  const productIds = new Set(products.map(identityOf));
  const ingredientIds = new Set(ingredients.map(identityOf));
  const recipeIds = new Set(recipes.map(identityOf));
  const catalogueIds = new Set(staging.cataloguePlacementIds || []);
  const placementConflicts = [];
  const placementByNac = new Map();
  let placementsMatched = 0;
  let placementsMissing = 0;
  let placementsWrongBranch = 0;
  for (const placement of placements) {
    if (placement.branchId !== "khobar") placementsWrongBranch += 1;
    if (!productIds.has(placement.foodicsProductIdentity)) {
      placementConflicts.push({
        nacPlacementId: placement.nacPlacementId,
        foodicsProductIdentity: placement.foodicsProductIdentity,
        reason: "foodics_product_not_in_evidence",
      });
    }
    const previous = placementByNac.get(placement.nacPlacementId);
    if (previous && previous !== placement.foodicsProductIdentity) {
      placementConflicts.push({
        nacPlacementId: placement.nacPlacementId,
        foodicsProductIdentity: placement.foodicsProductIdentity,
        reason: "nac_placement_has_two_foodics_products",
      });
    }
    placementByNac.set(placement.nacPlacementId, placement.foodicsProductIdentity);
    if (catalogueIds.has(placement.nacPlacementId)) placementsMatched += 1;
    else placementsMissing += 1;
  }

  const brokenIngredientRefs = [];
  const brokenRecipeRefs = [];
  let missingUnits = 0;
  let missingEffectiveDates = 0;
  for (const line of lines) {
    if (line.observedLineUnit == null) missingUnits += 1;
    if (line.effectiveFrom == null) missingEffectiveDates += 1;
    if (line.childInventoryIdentity && !ingredientIds.has(line.childInventoryIdentity)) {
      brokenIngredientRefs.push(line.observationKey);
    }
    if (line.childRecipeIdentity && !recipeIds.has(line.childRecipeIdentity)) {
      brokenRecipeRefs.push(line.observationKey);
    }
  }

  const modifierProblems = [];
  let modifiersWithoutRecipeEffect = 0;
  for (const link of modifiers) {
    if (!productIds.has(link.productIdentity)) {
      modifierProblems.push({ productIdentity: link.productIdentity, reason: "product_not_in_evidence" });
    }
    if (link.recipeEffect == null) modifiersWithoutRecipeEffect += 1;
  }

  const mappedProducts = new Set(placements.map((row) => row.foodicsProductIdentity));
  const recipeCandidates = products
    .filter((row) => mappedProducts.has(identityOf(row)) && Number(row.observedDirectLineCount) > 0)
    .map(identityOf)
    .sort();
  const ingredientCandidates = ingredients.filter((row) => row.nacIngredientId == null).length;
  const unapproved = [...products, ...ingredients, ...recipes, ...lines].filter((row) => row.operationallyApproved !== true).length;

  return {
    writes: 0,
    approvedForConsumption: false,
    phase2: classifyPhase2Evidence(phase2, placements, ingredients),
    nativeIdUniqueness: {
      ok: duplicateNativeIds.length === 0,
      duplicates: sorted(duplicateNativeIds),
    },
    duplicateSkus: {
      keptSeparate: true,
      skusWithMultipleTypedIdentities: duplicateSkus.length,
      sample: duplicateSkus.slice(0, 5),
    },
    cataloguePlacements: {
      total: placements.length,
      matchedInPublishedCatalogue: placementsMatched,
      missingFromPublishedCatalogue: placementsMissing,
      wrongBranch: placementsWrongBranch,
      conflicts: placementConflicts.sort((left, right) => String(left.nacPlacementId).localeCompare(String(right.nacPlacementId))),
      distinctFoodicsProducts: new Set(placements.map((row) => row.foodicsProductIdentity)).size,
    },
    recipes: {
      evidenceRows: recipes.length,
      mappedProductsWithObservedLines: recipeCandidates.length,
      candidateIdentities: recipeCandidates,
      operationalMatches: staging.inventoryRecipeCount ?? null,
    },
    ingredients: {
      evidenceRows: ingredients.length,
      unresolvedNacIngredientIds: ingredientCandidates,
      brokenLineReferences: sorted(brokenIngredientRefs),
      brokenRecipeReferences: sorted(brokenRecipeRefs),
      operationalMatches: staging.inventoryIngredientCount ?? null,
    },
    modifiers: {
      links: modifiers.length,
      withoutRecipeEffect: modifiersWithoutRecipeEffect,
      problems: modifierProblems,
    },
    missingUnits,
    missingEffectiveDates,
    missingApprovals: unapproved,
    staging: {
      branchId: staging.branchId || null,
      catalogueIds: catalogueIds.size,
      inventoryRecipeCount: staging.inventoryRecipeCount ?? null,
      inventoryIngredientCount: staging.inventoryIngredientCount ?? null,
    recipeSnapshotCount: staging.recipeSnapshotCount ?? null,
  },
};

function groupLines(lines) {
  const parents = new Map();
  const children = new Map();
  for (const line of lines) {
    const list = parents.get(line.parentIdentity) || [];
    list.push(line);
    parents.set(line.parentIdentity, list);
    if (!children.has(line.parentIdentity)) children.set(line.parentIdentity, new Set());
    if (line.childRecipeIdentity) children.get(line.parentIdentity).add(line.childRecipeIdentity);
    if (parents.has(line.childFoodicsInventoryIdentity)) {
      children.get(line.parentIdentity).add(line.childFoodicsInventoryIdentity);
    }
  }
  // A child can appear before its parent row. Connect those after every parent exists.
  for (const line of lines) {
    if (parents.has(line.childFoodicsInventoryIdentity)) {
      children.get(line.parentIdentity).add(line.childFoodicsInventoryIdentity);
    }
  }
  return { parents, children };
}

function reachableParents(start, children) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const current = stack.pop();
    if (seen.has(current)) continue;
    seen.add(current);
    for (const child of children.get(current) || []) stack.push(child);
  }
  return seen;
}

function graphHas(start, children, parents, predicate) {
  for (const parent of reachableParents(start, children)) {
    if ((parents.get(parent) || []).some(predicate)) return true;
  }
  return false;
}

function classifyPhase2Evidence(phase2, placements, ingredients = []) {
  if (!phase2) return null;
  const lines = phase2.lines || [];
  const costs = phase2.costObservations || [];
  const prices = phase2.historicalPrices || [];
  const { parents, children } = groupLines(lines);
  const mapped = new Set((placements || []).map((row) => row.foodicsProductIdentity));
  const catalogueParents = [...parents.keys()]
    .filter((parent) => mapped.has(parent) && parents.get(parent).some((line) => line.priorityTier === 0))
    .sort();

  let derivedUnits = 0;
  let missingUnits = 0;
  let conversionConflicts = 0;
  let verifiedQuantities = 0;
  let verifiedNativeIdentities = 0;
  let verifiedIdentityBridges = 0;
  let unresolvedIdentityBridges = 0;
  const unresolvedIngredients = new Set();
  const verifiedIngredients = new Set();
  for (const line of lines) {
    if (line.ingredientIdentityStatus === "VERIFIED" && line.childFoodicsInventoryIdentity && line.observedQuantity != null) {
      verifiedNativeIdentities += 1;
    }
    if (line.quantityStatus === "VERIFIED" && line.observedQuantity != null) verifiedQuantities += 1;
    if (line.lineUnitStatus === "DERIVABLE" && line.recoveredLineUnit && Array.isArray(line.lineUnitEvidence) && line.lineUnitEvidence.length > 0) {
      derivedUnits += 1;
    }
    if (line.lineUnitStatus === "MISSING" && line.recoveredLineUnit == null) missingUnits += 1;
    if (line.lineToStorageConversionStatus === "CONFLICTING" && line.lineToStorageFactor == null) conversionConflicts += 1;
    const verifiedBridge = line.nacIngredientIdentityStatus === "VERIFIED" && line.nacIngredientId;
    if (verifiedBridge) {
      verifiedIdentityBridges += 1;
      verifiedIngredients.add(line.childFoodicsInventoryIdentity);
    } else {
      unresolvedIdentityBridges += 1;
      if (line.childFoodicsInventoryIdentity) unresolvedIngredients.add(line.childFoodicsInventoryIdentity);
    }
  }

  let eligibleForManagerReview = 0;
  let blockedByMissingUnits = 0;
  let blockedByConversionConflicts = 0;
  let blockedByMissingEffectiveVersion = 0;
  for (const parent of catalogueParents) {
    const missing = graphHas(parent, children, parents, (line) => line.lineUnitStatus === "MISSING");
    const conflict = graphHas(parent, children, parents, (line) => line.lineToStorageConversionStatus === "CONFLICTING");
    const undated = (parents.get(parent) || []).every((line) => line.effectiveFrom == null);
    if (missing) blockedByMissingUnits += 1;
    if (conflict) blockedByConversionConflicts += 1;
    if (undated) blockedByMissingEffectiveVersion += 1;
    if (!missing && !conflict) eligibleForManagerReview += 1;
  }

  const preservedCosts = costs.filter((row) => row.status === "SOURCE_OBSERVED_NOT_APPROVED_COST" && row.costEffectiveDate == null && row.currency == null).length;
  return {
    writes: 0,
    approvedForConsumption: false,
    nativeIngredientIdentities: verifiedNativeIdentities,
    observedQuantities: verifiedQuantities,
    derivedUnits,
    missingUnits,
    conversionConflicts,
    costObservations: preservedCosts,
    approvedCurrentCosts: 0,
    historicalPriceObservations: prices.length,
    identityBridges: {
      verified: verifiedIdentityBridges,
      unresolved: unresolvedIdentityBridges,
      verifiedIngredients: verifiedIngredients.size,
      unresolvedLineIngredients: unresolvedIngredients.size,
      unresolvedIngredientRecords: ingredients.filter((row) => row.nacIngredientId == null).length,
    },
    catalogueRecipes: {
      withObservedLines: catalogueParents.length,
      eligibleForManagerReview,
      blockedByMissingUnits,
      blockedByConversionConflicts,
      blockedByMissingEffectiveVersion,
      eligibleForActivation: 0,
    },
    duplicateRecipesCreated: 0,
  };
}
}

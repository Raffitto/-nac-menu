/**
 * Manager review of recovered Khobar recipe evidence.
 * Reviewable evidence stays unapproved and non-operational.
 */
import { findDependencyCycle, parsePositiveQuantity } from "./recipeReadiness.js";

const REVIEW_ROLES = new Set([
  "ceo",
  "super_admin",
  "ops_manager",
  "branch_manager",
  "cost_controller",
  "developer",
  "network_gm",
  "branch_gm",
]);

const APPROVAL_ROLES = new Set([
  "ceo",
  "super_admin",
  "ops_manager",
  "branch_manager",
  "cost_controller",
]);

const RECIPE_RECORD_TYPES = new Set(["foodics_preparation", "foodics_other_recipe"]);

function buildRecipeInventoryIndex(recipes = []) {
  const byInventory = new Map();
  for (const recipe of recipes || []) {
    if (!RECIPE_RECORD_TYPES.has(recipe?.recordType) || !recipe?.nativeId) continue;
    if (recipe.inventoryRecordPresent === false) continue;
    const recipeIdentity = recipe.identity || `${recipe.recordType}:${recipe.nativeId}`;
    const inventoryIdentity = recipe.inventoryRecord || `foodics_inventory_item:${recipe.nativeId}`;
    if (!byInventory.has(inventoryIdentity)) {
      byInventory.set(inventoryIdentity, recipeIdentity);
    }
  }
  return byInventory;
}

function resolveChildRecipe(line, parents, recipeByInventory) {
  if (line.childRecipeIdentity) return line.childRecipeIdentity;
  if (line.childFoodicsInventoryIdentity && recipeByInventory.has(line.childFoodicsInventoryIdentity)) {
    return recipeByInventory.get(line.childFoodicsInventoryIdentity);
  }
  if (line.childFoodicsInventoryIdentity && parents.has(line.childFoodicsInventoryIdentity)) {
    return line.childFoodicsInventoryIdentity;
  }
  return null;
}

function groupLines(lines, recipes = []) {
  const recipeByInventory = buildRecipeInventoryIndex(recipes);
  const parents = new Map();
  for (const line of lines) {
    const list = parents.get(line.parentIdentity) || [];
    list.push(line);
    parents.set(line.parentIdentity, list);
  }
  const children = new Map();
  for (const parent of parents.keys()) children.set(parent, new Set());
  for (const line of lines) {
    const childRecipe = resolveChildRecipe(line, parents, recipeByInventory);
    if (childRecipe) children.get(line.parentIdentity).add(childRecipe);
  }
  return { parents, children, recipeByInventory };
}

function reachable(start, children) {
  const seen = new Set();
  const active = new Set();
  let hasCycle = false;

  function visit(node) {
    if (active.has(node)) {
      hasCycle = true;
      return;
    }
    if (seen.has(node)) return;
    seen.add(node);
    active.add(node);
    for (const child of children.get(node) || []) {
      visit(child);
    }
    active.delete(node);
  }

  visit(start);
  return { seen, hasCycle };
}

function provenance(line) {
  const evidence = Array.isArray(line.lineUnitEvidence) ? line.lineUnitEvidence : [];
  if (line.lineUnitStatus !== "DERIVABLE" || evidence.length === 0) return null;
  const first = evidence[0];
  return {
    status: "DERIVABLE",
    confidence: "cross_snapshot_match",
    sourceFile: first.sourceFile || null,
    sourceObservedOn: first.sourceObservedOn || null,
    sourceRow: first.sourceRow || null,
    evidenceCount: evidence.length,
    limitation: line.lineUnitLimitation || null,
  };
}

function reviewLine(line, parents, recipeByInventory) {
  const verifiedMapping = line.nacIngredientIdentityStatus === "VERIFIED" && line.nacIngredientId;
  const resolvedChildRecipe = resolveChildRecipe(line, parents, recipeByInventory);
  return {
    observationKey: line.observationKey,
    ingredientIdentity: line.childFoodicsInventoryIdentity || null,
    childRecipeIdentity: resolvedChildRecipe,
    lineKind: resolvedChildRecipe ? "preparation" : "ingredient",
    quantity: line.observedQuantity ?? null,
    unit: line.lineUnitStatus === "DERIVABLE" ? line.recoveredLineUnit || null : null,
    nativeUnit: line.nativeLineUnit ?? null,
    unitStatus: line.lineUnitStatus,
    unitProvenance: provenance(line),
    conversionStatus: line.lineToStorageConversionStatus,
    conversionFactor: line.lineToStorageConversionStatus === "CONFLICTING" ? null : line.lineToStorageFactor ?? null,
    conversionProvenance: line.lineToStorageNote || null,
    historicalCostEvidence: Array.isArray(line.sourceLineCostEvidenceIds) ? line.sourceLineCostEvidenceIds.length : 0,
    historicalPriceEvidence: Array.isArray(line.historicalPriceEvidenceIds) ? line.historicalPriceEvidenceIds.length : 0,
    approvedCost: null,
    effectiveFrom: null,
    nacIngredientId: verifiedMapping ? line.nacIngredientId : null,
    mappingStatus: verifiedMapping ? "verified" : "unresolved",
  };
}

export function buildRecipeReviewDocument({ products = [], placements = [], lines = [], recipes: recipeMasters = [] } = {}) {
  const { parents, children, recipeByInventory } = groupLines(lines, recipeMasters);
  const productByIdentity = new Map(products.map((product) => [`${product.recordType}:${product.nativeId}`, product]));
  const mapped = new Set(placements.map((placement) => placement.foodicsProductIdentity));
  const catalogueParents = [...parents.keys()]
    .filter((parent) => mapped.has(parent) && parents.get(parent).some((line) => line.priorityTier === 0))
    .sort();

  const recipes = catalogueParents.map((parent) => {
    const { seen: graph, hasCycle } = reachable(parent, children);
    const graphLines = [...graph].flatMap((identity) => parents.get(identity) || []);
    const directSource = (parents.get(parent) || []).filter((line) => line.priorityTier === 0);
    const directLines = directSource.map((line) => reviewLine(line, parents, recipeByInventory));
    const nestedSource = graphLines.filter((line) => line.parentIdentity !== parent);
    const nestedLines = nestedSource
      .map((line) => ({ ...reviewLine(line, parents, recipeByInventory), parentIdentity: line.parentIdentity }))
      .sort((left, right) => left.observationKey.localeCompare(right.observationKey));
    const dependencies = [...graph].flatMap((identity) => (parents.get(identity) || []).flatMap((line) => {
      const child = resolveChildRecipe(line, parents, recipeByInventory);
      return child ? [{ parentIdentity: identity, childIdentity: child, observationKey: line.observationKey }] : [];
    })).sort((left, right) => `${left.parentIdentity}|${left.childIdentity}|${left.observationKey}`
      .localeCompare(`${right.parentIdentity}|${right.childIdentity}|${right.observationKey}`));
    const shownSource = [...directSource, ...nestedSource];
    const missingUnit = graphLines.some((line) => line.lineUnitStatus === "MISSING");
    const conversionConflict = graphLines.some((line) => line.lineToStorageConversionStatus === "CONFLICTING");
    const missingQuantity = shownSource.some((line) => typeof parsePositiveQuantity(line.observedQuantity) !== "number");
    const cycle = findDependencyCycle(dependencies, parent);
    const blockingReasons = [];
    if (missingUnit) blockingReasons.push("missing_unit");
    if (conversionConflict) blockingReasons.push("conversion_conflict");
    if (missingQuantity) blockingReasons.push("missing_quantity");
    if (hasCycle) blockingReasons.push("circular_preparation");
    if (cycle) blockingReasons.push("recipe_cycle");
    blockingReasons.push("missing_effective_version", "missing_nac_ingredient");
    const product = productByIdentity.get(parent);
    const nestedPreparations = [...graph].filter((identity) => identity !== parent).sort();
    const ingredientParents = new Map();
    for (const line of graphLines) {
      if (!line.childFoodicsInventoryIdentity) continue;
      const set = ingredientParents.get(line.childFoodicsInventoryIdentity) || new Set();
      set.add(line.parentIdentity);
      ingredientParents.set(line.childFoodicsInventoryIdentity, set);
    }
    const sharedIngredients = [...ingredientParents.entries()]
      .filter(([, parentSet]) => parentSet.size > 1)
      .map(([identity]) => identity)
      .sort();
    return {
      productIdentity: parent,
      productName: product?.name || null,
      productSku: product?.sku || null,
      recipeIdentity: parent,
      approvalStatus: "unapproved",
      operational: false,
      reviewable: !missingUnit && !conversionConflict && !missingQuantity && !hasCycle && !cycle,
      blockingReasons,
      lines: directLines,
      nestedLines,
      dependencies,
      dependencyCycle: cycle,
      graphComplete: true,
      nestedPreparations,
      sharedIngredients,
      nestedBlockers: graphLines
        .filter((line) => line.parentIdentity !== parent && (line.lineUnitStatus === "MISSING" || line.lineToStorageConversionStatus === "CONFLICTING"))
        .map((line) => ({
          observationKey: line.observationKey,
          parentIdentity: line.parentIdentity,
          reason: line.lineUnitStatus === "MISSING" ? "missing_unit" : "conversion_conflict",
        }))
        .sort((left, right) => left.observationKey.localeCompare(right.observationKey)),
    };
  });

  const reviewable = recipes.filter((recipe) => recipe.reviewable);
  const blocked = recipes.filter((recipe) => !recipe.reviewable);
  return {
    branchId: "khobar",
    operational: false,
    approvedForConsumption: false,
    counts: {
      catalogueRecipes: recipes.length,
      reviewable: reviewable.length,
      blocked: blocked.length,
    },
    reviewable,
    blocked,
  };
}

export function canReviewRecipeEvidence({ role, branchIds = [], branchId } = {}) {
  if (branchId === "hettin" || branchId !== "khobar" || !branchIds.includes("khobar")) {
    return { ok: false, reason: "branch_isolated" };
  }
  if (!REVIEW_ROLES.has(role)) return { ok: false, reason: "manager_required" };
  return { ok: true };
}

export function presentRecipeReview({ document, role, branchIds = [], branchId } = {}) {
  const access = canReviewRecipeEvidence({ role, branchIds, branchId });
  if (!access.ok) {
    return {
      authorized: false,
      reason: access.reason,
      operational: false,
      approvedForConsumption: false,
      reviewable: [],
      blocked: [],
    };
  }
  return {
    authorized: true,
    operational: false,
    approvedForConsumption: false,
    counts: document?.counts || { reviewable: 0, blocked: 0 },
    reviewable: document?.reviewable || [],
    blocked: document?.blocked || [],
  };
}

export function evaluateRecipeApproval({
  role,
  branchIds = [],
  branchId,
  recipe,
  explicitApproval = null,
} = {}) {
  const reasons = [];
  if (!APPROVAL_ROLES.has(role)) reasons.push("manager_required");
  if (branchId !== "khobar" || !branchIds.includes(branchId)) reasons.push("branch_isolated");
  if (!explicitApproval || explicitApproval.confirmed !== true || explicitApproval.role !== role) reasons.push("explicit_approval_required");
  if (!explicitApproval?.effectiveFrom) reasons.push("effective_date_required");
  if (!recipe?.reviewable) reasons.push("evidence_blocked");
  const lines = recipe?.lines || [];
  if (lines.length === 0 || lines.some((line) => line.mappingStatus !== "verified" || !line.nacIngredientId)) reasons.push("unverified_ingredient");
  if (lines.some((line) => line.unit == null || line.unitStatus === "MISSING")) reasons.push("missing_unit");
  if (lines.some((line) => line.conversionStatus === "CONFLICTING")) reasons.push("conversion_conflict");
  return {
    permitted: reasons.length === 0,
    executed: false,
    approved: false,
    activated: false,
    consumptionPosted: false,
    writes: [],
    effectiveFrom: null,
    reasons,
  };
}

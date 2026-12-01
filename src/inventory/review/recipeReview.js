/**
 * Manager review of recovered Khobar recipe evidence.
 * Reviewable evidence stays unapproved and non-operational.
 */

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

function groupLines(lines) {
  const parents = new Map();
  for (const line of lines) {
    const list = parents.get(line.parentIdentity) || [];
    list.push(line);
    parents.set(line.parentIdentity, list);
  }
  const children = new Map();
  for (const parent of parents.keys()) children.set(parent, new Set());
  for (const line of lines) {
    if (line.childRecipeIdentity) children.get(line.parentIdentity).add(line.childRecipeIdentity);
    if (parents.has(line.childFoodicsInventoryIdentity)) {
      children.get(line.parentIdentity).add(line.childFoodicsInventoryIdentity);
    }
  }
  return { parents, children };
}

function reachable(start, children) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const current = stack.pop();
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(children.get(current) || []));
  }
  return seen;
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

function reviewLine(line) {
  const verifiedMapping = line.nacIngredientIdentityStatus === "VERIFIED" && line.nacIngredientId;
  return {
    observationKey: line.observationKey,
    ingredientIdentity: line.childFoodicsInventoryIdentity || null,
    childRecipeIdentity: line.childRecipeIdentity || null,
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

export function buildRecipeReviewDocument({ products = [], placements = [], lines = [] } = {}) {
  const { parents, children } = groupLines(lines);
  const productByIdentity = new Map(products.map((product) => [`${product.recordType}:${product.nativeId}`, product]));
  const mapped = new Set(placements.map((placement) => placement.foodicsProductIdentity));
  const catalogueParents = [...parents.keys()]
    .filter((parent) => mapped.has(parent) && parents.get(parent).some((line) => line.priorityTier === 0))
    .sort();

  const recipes = catalogueParents.map((parent) => {
    const graph = reachable(parent, children);
    const graphLines = [...graph].flatMap((identity) => parents.get(identity) || []);
    const directLines = (parents.get(parent) || []).filter((line) => line.priorityTier === 0).map(reviewLine);
    const missingUnit = graphLines.some((line) => line.lineUnitStatus === "MISSING");
    const conversionConflict = graphLines.some((line) => line.lineToStorageConversionStatus === "CONFLICTING");
    const blockingReasons = [];
    if (missingUnit) blockingReasons.push("missing_unit");
    if (conversionConflict) blockingReasons.push("conversion_conflict");
    blockingReasons.push("missing_effective_version", "missing_nac_ingredient");
    const product = productByIdentity.get(parent);
    return {
      productIdentity: parent,
      productName: product?.name || null,
      productSku: product?.sku || null,
      recipeIdentity: parent,
      approvalStatus: "unapproved",
      operational: false,
      reviewable: !missingUnit && !conversionConflict,
      blockingReasons,
      lines: directLines,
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

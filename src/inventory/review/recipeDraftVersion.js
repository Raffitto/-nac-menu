/**
 * Draft NAC recipe versions from recovered evidence.
 * Drafts are never active and never consume stock.
 */
import { evaluateRecipeApproval } from "./recipeReview.js";

export function proposeRecipeDraftVersion({
  recipe,
  mappings = {},
  actor,
  effectiveFrom = null,
  at = new Date().toISOString(),
} = {}) {
  if (!recipe?.reviewable) {
    return { ok: false, reason: "evidence_blocked", draft: null };
  }
  if (!actor?.role || !["ceo", "super_admin", "ops_manager", "branch_manager", "cost_controller", "developer", "network_gm", "branch_gm"].includes(actor.role)) {
    return { ok: false, reason: "manager_required", draft: null };
  }
  const lines = (recipe.lines || []).map((line) => {
    const mapped = mappings[line.ingredientIdentity] || null;
    return {
      ...line,
      nacIngredientId: mapped?.nacIngredientId || line.nacIngredientId || null,
      mappingStatus: mapped?.nacIngredientId ? "verified" : line.mappingStatus,
      humanCode: mapped?.humanCode || null,
    };
  });
  const blockers = [];
  if (lines.some((line) => line.mappingStatus !== "verified" || !line.nacIngredientId)) blockers.push("missing_nac_ingredient");
  if (lines.some((line) => line.unit == null || line.unitStatus === "MISSING")) blockers.push("missing_unit");
  if (lines.some((line) => line.conversionStatus === "CONFLICTING")) blockers.push("conversion_conflict");
  if (!effectiveFrom) blockers.push("missing_effective_version");
  return {
    ok: true,
    draft: {
      draftId: `draft:${recipe.recipeIdentity}:${at}`,
      recipeIdentity: recipe.recipeIdentity,
      productIdentity: recipe.productIdentity,
      productName: recipe.productName,
      status: "draft",
      operational: false,
      approved: false,
      active: false,
      effectiveFrom: effectiveFrom || null,
      proposedBy: actor.email || null,
      proposedAt: at,
      lines,
      blockers,
      readiness: blockers.length === 0 ? "ready_for_explicit_approval" : "blocked",
    },
  };
}

export function evaluateDraftApprovalReadiness({ draft, role, branchIds = [], branchId = "khobar", explicitApproval = null } = {}) {
  const recipe = {
    reviewable: draft?.status === "draft" && (draft.blockers || []).every((reason) => reason === "missing_effective_version" ? Boolean(explicitApproval?.effectiveFrom || draft.effectiveFrom) : true) && !(draft.blockers || []).includes("missing_unit") && !(draft.blockers || []).includes("conversion_conflict") && !(draft.blockers || []).includes("missing_nac_ingredient"),
    lines: draft?.lines || [],
  };
  // Rebuild reviewable flag from draft state without inventing readiness.
  const mappedReady = (draft?.lines || []).every((line) => line.mappingStatus === "verified" && line.nacIngredientId && line.unit);
  const conversionReady = (draft?.lines || []).every((line) => line.conversionStatus !== "CONFLICTING");
  const reviewable = Boolean(draft && mappedReady && conversionReady);
  const decision = evaluateRecipeApproval({
    role,
    branchIds,
    branchId,
    recipe: { ...recipe, reviewable },
    explicitApproval,
  });
  return {
    ...decision,
    draftId: draft?.draftId || null,
    consumptionEligible: false,
  };
}

/**
 * Draft NAC recipe versions from recovered evidence.
 * Drafts are never active and never consume stock. Identities come only from the
 * verified registry; a caller-supplied id is never trusted. Incomplete recipes are
 * kept as blocked drafts with actionable errors.
 */
import { evaluateRecipeApproval } from "./recipeReview.js";
import { evaluateRecipeReadiness } from "./recipeReadiness.js";

const DRAFT_ROLES = ["ceo", "super_admin", "ops_manager", "branch_manager", "cost_controller", "developer", "network_gm", "branch_gm"];

export function proposeRecipeDraftVersion({
  recipe,
  registry = [],
  mappings = {},
  actor,
  effectiveFrom = null,
  preparationDefinitions = {},
  exceptionQueues = null,
  at = new Date().toISOString(),
} = {}) {
  if (!recipe?.reviewable) {
    return {
      ok: false,
      reason: "evidence_blocked",
      draft: null,
      errors: [{
        code: "evidence_blocked",
        severity: "blocker",
        message: "The recovered evidence for this recipe is blocked, so no draft can be proposed.",
        action: "Resolve the recipe's blocking reasons in the review before drafting.",
      }],
    };
  }
  if (!actor?.role || !DRAFT_ROLES.includes(actor.role)) {
    return { ok: false, reason: "manager_required", draft: null };
  }
  const evaluation = evaluateRecipeReadiness({
    recipe,
    registry,
    mappings,
    effectiveFrom,
    preparationDefinitions,
    exceptionQueues,
  });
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
      lines: evaluation.directLines,
      nestedLines: evaluation.nestedLines,
      dependencies: evaluation.dependencies,
      graphComplete: evaluation.graphComplete,
      preparationDefinitions: preparationDefinitions || {},
      blockers: evaluation.blockers,
      errors: evaluation.errors,
      readiness: evaluation.readiness,
    },
  };
}

/**
 * Approval readiness is recomputed from the draft's own lines. A draft is reviewable
 * only if the strict readiness check passes; stored blocker lists are never trusted
 * alone. Passing `registry` rechecks identities against the verified registry.
 */
export function evaluateDraftApprovalReadiness({
  draft,
  role,
  branchIds = [],
  branchId = "khobar",
  explicitApproval = null,
  registry = null,
} = {}) {
  let reviewable = false;
  let errors = [];
  if (draft?.status === "draft") {
    const effectiveFrom = explicitApproval?.effectiveFrom || draft.effectiveFrom || null;
    if (registry) {
      const evaluation = evaluateRecipeReadiness({
        recipe: {
          recipeIdentity: draft.recipeIdentity,
          lines: draft.lines,
          nestedLines: draft.nestedLines,
          dependencies: draft.dependencies,
          graphComplete: draft.graphComplete,
        },
        registry,
        effectiveFrom,
        preparationDefinitions: draft.preparationDefinitions || {},
      });
      reviewable = evaluation.ready;
      errors = evaluation.errors;
    } else {
      const storedBlockers = (draft.blockers || []).filter((code) => code !== "missing_effective_version");
      const stored = storedBlockers.length === 0 && Boolean(effectiveFrom) && draft.graphComplete === true;
      const identified = [...(draft.lines || []), ...(draft.nestedLines || [])]
        .every((line) => line.mappingStatus === "verified" && line.nacIngredientId);
      reviewable = stored && identified && (draft.lines || []).length > 0;
      if (!reviewable) {
        errors = [{ code: "draft_not_ready", severity: "blocker", message: "The draft still has blockers.", action: "Resolve the draft's listed errors." }];
      }
    }
  }
  const decision = evaluateRecipeApproval({
    role,
    branchIds,
    branchId,
    recipe: { reviewable, lines: draft?.lines || [] },
    explicitApproval,
  });
  return {
    ...decision,
    readinessErrors: errors,
    draftId: draft?.draftId || null,
    consumptionEligible: false,
  };
}

/**
 * Classify remaining recipe evidence exceptions without inventing values.
 */

export function classifyRecipeExceptions({ document = null, lines = [] } = {}) {
  const groups = [];
  const missingUnits = lines.filter((line) => line.lineUnitStatus === "MISSING");
  const conversionConflicts = lines.filter((line) => line.lineToStorageConversionStatus === "CONFLICTING");
  const unresolvedMappings = lines.filter((line) => line.nacIngredientIdentityStatus !== "VERIFIED" || !line.nacIngredientId);
  const missingDates = lines.filter((line) => line.effectiveFrom == null);
  groups.push({
    key: "missing_units",
    count: missingUnits.length,
    resolution: "external_evidence",
    workRequest: missingUnits.length > 0,
    sample: missingUnits.slice(0, 5).map((line) => line.observationKey),
  });
  groups.push({
    key: "conversion_conflicts",
    count: conversionConflicts.length,
    resolution: "external_evidence",
    workRequest: conversionConflicts.length > 0,
    sample: conversionConflicts.slice(0, 5).map((line) => line.observationKey),
  });
  groups.push({
    key: "unresolved_nac_ingredient_mappings",
    count: unresolvedMappings.length,
    resolution: "manager_verification",
    workRequest: false,
    sample: unresolvedMappings.slice(0, 5).map((line) => line.observationKey),
  });
  groups.push({
    key: "missing_effective_versions",
    count: missingDates.length,
    resolution: "manager_approval_workflow",
    workRequest: false,
    sample: [],
  });
  if (document) {
    groups.push({
      key: "blocked_khobar_recipes",
      count: document.blocked?.length || 0,
      resolution: "clear_unit_or_conversion_blockers",
      workRequest: (document.blocked || []).some((recipe) => recipe.blockingReasons.includes("missing_unit") || recipe.blockingReasons.includes("conversion_conflict")),
      sample: (document.blocked || []).slice(0, 5).map((recipe) => recipe.productIdentity),
    });
    groups.push({
      key: "reviewable_unapproved_khobar_recipes",
      count: document.reviewable?.length || 0,
      resolution: "manager_review",
      workRequest: false,
      sample: (document.reviewable || []).slice(0, 5).map((recipe) => recipe.productIdentity),
    });
  }
  return {
    classification: "EXCEPTIONS_NOT_AUTO_RESOLVED",
    groups,
    inventedValues: 0,
  };
}

export function workRequestForExceptions(exceptions) {
  const needed = (exceptions?.groups || []).filter((group) => group.workRequest && group.count > 0);
  if (!needed.length) return null;
  return {
    taskId: "NAC-RECIPE-EVIDENCE-003",
    owner: "Work",
    status: "NEW",
    objective: "Supply source-backed evidence for remaining missing units and conversion conflicts without inventing values.",
    groups: needed.map((group) => ({ key: group.key, count: group.count, sample: group.sample })),
  };
}

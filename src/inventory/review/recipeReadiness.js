/**
 * Strict recipe readiness. A recipe is ready for explicit approval only when every
 * direct and nested line has a registry-verified NAC identity, a positive quantity,
 * a source-backed unit and conversion, and every preparation dependency resolves
 * without a cycle. Missing values stay missing: nothing here defaults, repairs or
 * approves. Readiness never activates a recipe or permits stock consumption.
 */

// Same shape as the registry's UUID rule; kept local so readiness has no registry coupling.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL_PATTERN = /^\d+(\.\d+)?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

const UNIT_READY = new Set(["DERIVABLE", "VERIFIED"]);
const CONVERSION_READY = new Set(["DERIVABLE", "VERIFIED"]);

export const READINESS_BLOCKERS = Object.freeze({
  missingIngredient: "missing_nac_ingredient",
  invalidIngredient: "invalid_nac_ingredient",
  quantityMissing: "quantity_missing",
  quantityInvalid: "quantity_invalid",
  missingUnit: "missing_unit",
  unitPartial: "unit_partial_historical",
  conversionConflict: "conversion_conflict",
  conversionUnresolved: "conversion_unresolved",
  missingEffectiveVersion: "missing_effective_version",
  graphUnavailable: "nested_graph_unavailable",
  dependencyUnresolved: "nested_dependency_unresolved",
  nestedVersionMissing: "nested_version_missing",
  nestedYieldMissing: "nested_yield_missing",
  cycle: "recipe_cycle",
  noLines: "recipe_has_no_lines",
});

export function isNacUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Returns null when the value is absent, a positive finite number when valid, or false when present but invalid. */
export function parsePositiveQuantity(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : false;
  if (typeof value === "string" && DECIMAL_PATTERN.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : false;
  }
  return false;
}

function validDate(value) {
  return typeof value === "string" && DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

function typedKey(recordType, nativeFoodicsId) {
  return `${recordType}:${nativeFoodicsId}`;
}

/**
 * Index verified registry records by typed Foodics identity. An id shared by two
 * typed identities is unusable for both, and so is a record that is not a verified reference.
 */
export function buildVerifiedRegistryIndex(registry = []) {
  if (registry && typeof registry.get === "function" && typeof registry.has === "function") return registry;
  const rows = Array.isArray(registry) ? registry : Object.values(registry || {});
  const byIdentity = new Map();
  const byId = new Map();
  for (const row of rows) {
    if (!row || !row.recordType || !row.nativeFoodicsId) continue;
    const verified = row.mappingStatus === "verified_reference" || row.status === "verified";
    if (!verified || !isNacUuid(row.id)) continue;
    const key = typedKey(row.recordType, row.nativeFoodicsId);
    if (byIdentity.has(key)) continue;
    byIdentity.set(key, row);
    const list = byId.get(row.id) || [];
    list.push(key);
    byId.set(row.id, list);
  }
  for (const [id, keys] of byId) {
    if (keys.length > 1) for (const key of keys) byIdentity.set(key, { collision: true, id });
  }
  return byIdentity;
}

/**
 * Cycle search over `{ parentIdentity, childIdentity }` edges reachable from `root`.
 * Returns the identity path that closes the loop, or null.
 */
export function findDependencyCycle(edges = [], root = null) {
  const children = new Map();
  for (const edge of edges) {
    if (!edge?.parentIdentity || !edge?.childIdentity) continue;
    const list = children.get(edge.parentIdentity) || [];
    list.push(edge.childIdentity);
    children.set(edge.parentIdentity, list);
  }
  const state = new Map();
  const path = [];
  function visit(node) {
    state.set(node, 1);
    path.push(node);
    for (const next of children.get(node) || []) {
      if (state.get(next) === 1) return [...path.slice(path.indexOf(next)), next];
      if (!state.has(next)) {
        const found = visit(next);
        if (found) return found;
      }
    }
    path.pop();
    state.set(node, 2);
    return null;
  }
  const starts = root ? [root] : [...children.keys()];
  for (const start of starts) {
    if (state.has(start)) continue;
    const found = visit(start);
    if (found) return found;
  }
  return null;
}

function issue(code, detail) {
  return { code, severity: "blocker", ...detail };
}

function lineLabel(line) {
  return line.observationKey || line.ingredientIdentity || "unknown line";
}

function evaluateLine({ line, scope, recipeIdentity, index, mappings, exceptionKeys }) {
  const errors = [];
  const base = {
    scope,
    recipeIdentity,
    parentIdentity: line.parentIdentity || recipeIdentity,
    lineKey: line.observationKey || null,
    ingredientIdentity: line.ingredientIdentity || null,
  };
  const label = lineLabel(line);

  const registryRow = line.ingredientIdentity ? index.get(line.ingredientIdentity) : null;
  const supplied = line.ingredientIdentity ? mappings?.[line.ingredientIdentity] : null;
  let nacIngredientId = null;
  let humanCode = null;
  if (!line.ingredientIdentity) {
    errors.push(issue(READINESS_BLOCKERS.missingIngredient, {
      ...base,
      field: "ingredientIdentity",
      message: `Line ${label} has no typed ingredient identity.`,
      action: "Restore the typed Foodics ingredient reference on this line before drafting.",
    }));
  } else if (!registryRow) {
    errors.push(issue(READINESS_BLOCKERS.missingIngredient, {
      ...base,
      field: "nacIngredientId",
      message: `Ingredient ${line.ingredientIdentity} on line ${label} is not in the verified NAC ingredient registry.`,
      action: "Verify this typed ingredient in Ingredient verification. A caller-supplied id is not accepted.",
    }));
  } else if (registryRow.collision) {
    errors.push(issue(READINESS_BLOCKERS.invalidIngredient, {
      ...base,
      field: "nacIngredientId",
      message: `Ingredient ${line.ingredientIdentity} shares NAC id ${registryRow.id} with another typed identity.`,
      action: "Correct the registry so each NAC UUID maps to exactly one typed Foodics identity.",
    }));
  } else if (supplied?.nacIngredientId && supplied.nacIngredientId !== registryRow.id) {
    errors.push(issue(READINESS_BLOCKERS.invalidIngredient, {
      ...base,
      field: "nacIngredientId",
      message: `Supplied id for ${line.ingredientIdentity} does not match the verified registry id.`,
      action: "Discard the supplied mapping and use the verified registry record.",
    }));
  } else {
    nacIngredientId = registryRow.id;
    humanCode = registryRow.humanCode || null;
  }

  const quantity = parsePositiveQuantity(line.quantity);
  if (quantity === null) {
    errors.push(issue(READINESS_BLOCKERS.quantityMissing, {
      ...base,
      field: "quantity",
      message: `Line ${label} has no quantity. It is not defaulted.`,
      action: "Obtain the quantity from a dated source and record it; do not assume 1.",
    }));
  } else if (quantity === false) {
    errors.push(issue(READINESS_BLOCKERS.quantityInvalid, {
      ...base,
      field: "quantity",
      message: `Line ${label} quantity is not a positive number.`,
      action: "Correct the quantity from the source record.",
    }));
  }

  if (line.unit == null || line.unit === "" || line.unitStatus === "MISSING") {
    errors.push(issue(READINESS_BLOCKERS.missingUnit, {
      ...base,
      field: "unit",
      message: `Line ${label} has no source-backed unit.`,
      action: "Keep blocked until a dated source establishes the unit.",
    }));
  } else if (!UNIT_READY.has(line.unitStatus)) {
    errors.push(issue(READINESS_BLOCKERS.missingUnit, {
      ...base,
      field: "unitStatus",
      message: `Line ${label} unit status ${line.unitStatus ?? "unknown"} is not source-verified.`,
      action: "Resolve the unit evidence before readiness.",
    }));
  }
  if (exceptionKeys?.partialUnits?.has(line.observationKey)) {
    errors.push(issue(READINESS_BLOCKERS.unitPartial, {
      ...base,
      field: "unit",
      message: `Line ${label} unit is a current observation only; its historical state is unverified.`,
      action: "Management or Work must confirm the effective unit. It is never auto-approved.",
    }));
  }

  if (line.conversionStatus === "CONFLICTING") {
    errors.push(issue(READINESS_BLOCKERS.conversionConflict, {
      ...base,
      field: "conversionFactor",
      message: `Line ${label} has a conflicting unit conversion.`,
      action: "Management must confirm the conversion (see the management decision register).",
    }));
  } else if (!CONVERSION_READY.has(line.conversionStatus)) {
    errors.push(issue(READINESS_BLOCKERS.conversionUnresolved, {
      ...base,
      field: "conversionStatus",
      message: `Line ${label} conversion status ${line.conversionStatus ?? "unknown"} is not source-verified.`,
      action: "Resolve the unit conversion evidence before readiness.",
    }));
  }
  if (exceptionKeys?.conversionConflicts?.has(line.observationKey) && line.conversionStatus !== "CONFLICTING") {
    errors.push(issue(READINESS_BLOCKERS.conversionConflict, {
      ...base,
      field: "conversionFactor",
      message: `Line ${label} is in the unresolved conversion-conflict queue.`,
      action: "Management must confirm the conversion before readiness.",
    }));
  }

  return { errors, nacIngredientId, humanCode };
}

function keySet(rows) {
  return new Set((rows || []).map((row) => (typeof row === "string" ? row : row?.observationKey)).filter(Boolean));
}

/**
 * Evaluate readiness of a review recipe document against the verified registry.
 * `preparationDefinitions[childIdentity]` must carry `effectiveFrom` and a
 * `finishedYield: { quantity, unit }` for every nested preparation.
 */
export function evaluateRecipeReadiness({
  recipe,
  registry = [],
  mappings = {},
  effectiveFrom = null,
  preparationDefinitions = {},
  exceptionQueues = null,
} = {}) {
  const errors = [];
  const recipeIdentity = recipe?.recipeIdentity || null;
  const index = buildVerifiedRegistryIndex(registry);
  const exceptionKeys = exceptionQueues
    ? { partialUnits: keySet(exceptionQueues.partialUnits), conversionConflicts: keySet(exceptionQueues.conversionConflicts) }
    : null;

  const directLines = Array.isArray(recipe?.lines) ? recipe.lines : [];
  const nestedLines = Array.isArray(recipe?.nestedLines) ? recipe.nestedLines : [];
  const dependencies = Array.isArray(recipe?.dependencies) ? recipe.dependencies : [];

  if (directLines.length === 0) {
    errors.push(issue(READINESS_BLOCKERS.noLines, {
      scope: "direct",
      recipeIdentity,
      field: "lines",
      message: "The recipe has no lines.",
      action: "A recipe without lines cannot be ready.",
    }));
  }

  const resolvedDirect = directLines.map((line) => {
    const result = evaluateLine({ line, scope: "direct", recipeIdentity, index, mappings, exceptionKeys });
    errors.push(...result.errors);
    return { line, ...result };
  });

  const graphKnown = recipe?.graphComplete === true;
  if (!graphKnown) {
    errors.push(issue(READINESS_BLOCKERS.graphUnavailable, {
      scope: "nested",
      recipeIdentity,
      field: "nestedLines",
      message: "The nested preparation graph is not part of this recipe document, so nested lines cannot be checked.",
      action: "Rebuild the recipe review from the verified evidence masters so nested lines and dependencies are included.",
    }));
  }

  const resolvedNested = nestedLines.map((line) => {
    const result = evaluateLine({ line, scope: "nested", recipeIdentity, index, mappings, exceptionKeys });
    errors.push(...result.errors);
    return { line, ...result };
  });

  const cycle = findDependencyCycle(dependencies, recipeIdentity);
  if (cycle) {
    errors.push(issue(READINESS_BLOCKERS.cycle, {
      scope: "nested",
      recipeIdentity,
      field: "dependencies",
      path: cycle,
      message: `Recipe dependencies form a cycle: ${cycle.join(" -> ")}.`,
      action: "Remove the circular preparation reference at the source before drafting.",
    }));
  }

  const parentsWithLines = new Set(nestedLines.map((line) => line.parentIdentity).filter(Boolean));
  const seenChildren = new Set();
  for (const edge of dependencies) {
    const child = edge?.childIdentity;
    if (!child || seenChildren.has(child)) continue;
    seenChildren.add(child);
    if (child === recipeIdentity) continue;
    if (!parentsWithLines.has(child)) {
      errors.push(issue(READINESS_BLOCKERS.dependencyUnresolved, {
        scope: "nested",
        recipeIdentity,
        parentIdentity: edge.parentIdentity || null,
        lineKey: edge.observationKey || null,
        ingredientIdentity: child,
        field: "dependencies",
        message: `Preparation ${child} is referenced but none of its lines are present.`,
        action: "Recover the preparation's recipe lines or keep this recipe blocked.",
      }));
      continue;
    }
    const definition = preparationDefinitions?.[child] || null;
    if (!definition || !validDate(definition.effectiveFrom)) {
      errors.push(issue(READINESS_BLOCKERS.nestedVersionMissing, {
        scope: "nested",
        recipeIdentity,
        ingredientIdentity: child,
        field: "effectiveFrom",
        message: `Preparation ${child} has no effective recipe version.`,
        action: "Management must supply a branch-effective version for the preparation.",
      }));
    }
    const finished = definition?.finishedYield;
    if (!finished || parsePositiveQuantity(finished.quantity) === null || parsePositiveQuantity(finished.quantity) === false || !finished.unit) {
      errors.push(issue(READINESS_BLOCKERS.nestedYieldMissing, {
        scope: "nested",
        recipeIdentity,
        ingredientIdentity: child,
        field: "finishedYield",
        message: `Preparation ${child} has no source-backed finished yield.`,
        action: "A finished yield is required to convert preparation portions; it is never defaulted to 100% or 1.",
      }));
    }
  }

  const resolvedEffective = effectiveFrom || recipe?.effectiveFrom || null;
  if (!resolvedEffective || !validDate(resolvedEffective)) {
    errors.push(issue(READINESS_BLOCKERS.missingEffectiveVersion, {
      scope: "direct",
      recipeIdentity,
      field: "effectiveFrom",
      message: resolvedEffective ? "The effective date is not a valid date." : "No effective date has been supplied.",
      action: "Management must provide the branch-effective start date explicitly.",
    }));
  }

  const blockers = [...new Set(errors.map((row) => row.code))];
  return {
    ready: errors.length === 0,
    readiness: errors.length === 0 ? "ready_for_explicit_approval" : "blocked",
    blockers,
    errors,
    directLines: resolvedDirect.map((row) => resolveLineOutput(row)),
    nestedLines: resolvedNested.map((row) => resolveLineOutput(row)),
    dependencies,
    graphComplete: graphKnown,
    operational: false,
    approved: false,
    consumptionEligible: false,
  };
}

function resolveLineOutput({ line, nacIngredientId, humanCode }) {
  return {
    ...line,
    nacIngredientId: nacIngredientId || null,
    humanCode: humanCode || null,
    mappingStatus: nacIngredientId ? "verified" : "unresolved",
  };
}

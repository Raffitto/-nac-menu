/**
 * High-confidence ingredient and preparation proposals from typed Foodics identities.
 * Classification uses verified typed recipe-to-inventory relationships, never SKU or name alone.
 * Proposals stay inactive and unverified until a manager decides.
 */
import { createIngredientRegistry } from "./ingredientRegistry.js";

const RECIPE_RECORD_TYPES = new Set(["foodics_preparation", "foodics_other_recipe"]);

function typedIdentity(row) {
  if (!row?.recordType || !row?.nativeId) return null;
  return `${row.recordType}:${row.nativeId}`;
}

function nativeIdFromIdentity(identity) {
  const text = String(identity || "");
  const index = text.indexOf(":");
  return index === -1 ? "" : text.slice(index + 1);
}

function recordTypeFromIdentity(identity) {
  const text = String(identity || "");
  const index = text.indexOf(":");
  return index === -1 ? "" : text.slice(0, index);
}

/**
 * Build a typed bridge from inventory identities to preparation/subrecipe records.
 * Uses only explicit typed record links (`inventoryRecord`, `childRecipeIdentity`),
 * never name or SKU heuristics.
 */
export function buildTypedRecipeBridge({ recipes = [], lines = [] } = {}) {
  const byInventoryIdentity = new Map();
  const byRecipeIdentity = new Map();
  const childLinesByParent = new Map();
  const parentsByChildInventory = new Map();
  const conflicts = new Set();

  function registerLink(inventoryIdentity, link) {
    if (!inventoryIdentity || !link?.linkedRecipeIdentity) return;
    const existing = byInventoryIdentity.get(inventoryIdentity);
    if (existing && existing.linkedRecipeIdentity !== link.linkedRecipeIdentity) {
      conflicts.add(inventoryIdentity);
      existing.conflict = true;
      return;
    }
    if (!existing) {
      byInventoryIdentity.set(inventoryIdentity, { ...link, conflict: false });
    } else if (existing.inferredFromLine && !link.inferredFromLine) {
      byInventoryIdentity.set(inventoryIdentity, { ...link, conflict: existing.conflict });
    }
  }

  for (const recipe of recipes || []) {
    if (!RECIPE_RECORD_TYPES.has(recipe?.recordType) || !recipe?.nativeId) continue;
    const recipeId = recipe.identity || `${recipe.recordType}:${recipe.nativeId}`;
    const link = {
      linkedRecipeIdentity: recipeId,
      recipeRecordType: recipe.recordType,
      observedIngredientLineCount: recipe.observedIngredientLineCount ?? null,
      sourceFile: recipe.sourceFile || null,
      sourceObservedAt: recipe.sourceObservedAt || null,
      sourceSha256: recipe.sourceSha256 || null,
      inventoryRecordPresent: recipe.inventoryRecordPresent ?? null,
      inferredFromLine: false,
    };
    byRecipeIdentity.set(recipeId, link);
    if (recipe.inventoryRecordPresent !== false) {
      const invIdentity = recipe.inventoryRecord || `foodics_inventory_item:${recipe.nativeId}`;
      registerLink(invIdentity, link);
    }
  }

  for (const line of lines || []) {
    const parentId = line?.parentIdentity;
    if (parentId) {
      childLinesByParent.set(parentId, (childLinesByParent.get(parentId) || 0) + 1);
    }
    const childInv = line?.childFoodicsInventoryIdentity;
    if (childInv) {
      if (!parentsByChildInventory.has(childInv)) {
        parentsByChildInventory.set(childInv, {
          products: new Set(),
          preparations: new Set(),
          otherRecipes: new Set(),
        });
      }
      const stats = parentsByChildInventory.get(childInv);
      const parentType = line.parentRecordType || recordTypeFromIdentity(parentId);
      if (parentType === "foodics_product") stats.products.add(parentId);
      else if (parentType === "foodics_preparation") stats.preparations.add(parentId);
      else if (parentType === "foodics_other_recipe") stats.otherRecipes.add(parentId);
    }

    const childRecipe = line?.childRecipeIdentity;
    if (childRecipe && childInv) {
      const recipeType = recordTypeFromIdentity(childRecipe);
      if (!RECIPE_RECORD_TYPES.has(recipeType)) continue;
      if (nativeIdFromIdentity(childRecipe) !== nativeIdFromIdentity(childInv)) {
        conflicts.add(childInv);
        continue;
      }
      if (!byInventoryIdentity.has(childInv)) {
        registerLink(childInv, {
          linkedRecipeIdentity: childRecipe,
          recipeRecordType: recipeType,
          observedIngredientLineCount: null,
          sourceFile: line.quantitySource?.file || null,
          sourceObservedAt: line.sourceObservedAt || null,
          sourceSha256: line.quantitySource?.sha256 || null,
          inventoryRecordPresent: true,
          inferredFromLine: true,
        });
      }
    }
  }

  return {
    byInventoryIdentity,
    byRecipeIdentity,
    childLinesByParent,
    parentsByChildInventory,
    conflicts,
  };
}

export function classifyInventoryEntity(record, bridge = null) {
  const identity = typedIdentity(record);
  if (!identity || record?.deletedAt != null) {
    return {
      entityClassification: "unresolved_entity",
      family: null,
      linkedRecipeIdentity: null,
      recipeRecordType: null,
      recipeProvenance: null,
    };
  }
  if (record.recordType === "foodics_product") {
    return {
      entityClassification: "finished_product",
      family: null,
      linkedRecipeIdentity: null,
      recipeRecordType: null,
      recipeProvenance: null,
    };
  }
  if (bridge?.conflicts?.has(identity)) {
    return {
      entityClassification: "unresolved_entity",
      family: null,
      linkedRecipeIdentity: null,
      recipeRecordType: null,
      recipeProvenance: null,
    };
  }
  const linked = bridge?.byInventoryIdentity?.get(identity)
    || bridge?.byRecipeIdentity?.get(identity)
    || null;
  if (RECIPE_RECORD_TYPES.has(record.recordType) || linked) {
    const recipeIdentity = linked?.linkedRecipeIdentity || identity;
    const recipeType = linked?.recipeRecordType || record.recordType;
    return {
      entityClassification: "preparation_or_subrecipe",
      family: "preparation",
      linkedRecipeIdentity: recipeIdentity,
      recipeRecordType: recipeType,
      recipeProvenance: linked
        ? {
          recipeIdentity,
          recipeRecordType: recipeType,
          sourceFile: linked.sourceFile || null,
          sourceObservedAt: linked.sourceObservedAt || null,
          sourceSha256: linked.sourceSha256 || null,
        }
        : null,
    };
  }
  if (record.foodicsIsProduct === true) {
    return {
      entityClassification: "supply",
      family: "supply",
      linkedRecipeIdentity: null,
      recipeRecordType: null,
      recipeProvenance: null,
    };
  }
  if (record.recordType === "foodics_inventory_item") {
    return {
      entityClassification: "raw_ingredient",
      family: "ingredient",
      linkedRecipeIdentity: null,
      recipeRecordType: null,
      recipeProvenance: null,
    };
  }
  return {
    entityClassification: "unresolved_entity",
    family: null,
    linkedRecipeIdentity: null,
    recipeRecordType: null,
    recipeProvenance: null,
  };
}

function confidenceFor(record, usageCount, classification) {
  if (classification?.entityClassification === "unresolved_entity" || classification?.entityClassification === "finished_product") {
    return "none";
  }
  if (!record.nativeId || !record.recordType) return "none";
  if (usageCount >= 3 && record.inventoryIngredientUnitObserved) return "high";
  if (usageCount >= 1) return "medium";
  return "low";
}

export function buildHighConfidenceIngredientProposals({ ingredients = [], lines = [], recipes = [] } = {}) {
  const bridge = buildTypedRecipeBridge({ recipes, lines });
  const usage = new Map();
  for (const line of lines) {
    const key = line.childFoodicsInventoryIdentity;
    if (!key) continue;
    usage.set(key, (usage.get(key) || 0) + 1);
  }
  const bySku = new Map();
  for (const row of ingredients) {
    if (!row.sku) continue;
    const list = bySku.get(row.sku) || [];
    list.push(`${row.recordType}:${row.nativeId}`);
    bySku.set(row.sku, list);
  }
  const ambiguousSkus = new Set([...bySku.entries()].filter(([, ids]) => new Set(ids).size > 1).map(([sku]) => sku));
  const proposals = [];
  const ambiguous = [];
  for (const row of ingredients) {
    const identity = `${row.recordType}:${row.nativeId}`;
    const classification = classifyInventoryEntity(row, bridge);
    const usageCount = usage.get(identity) || 0;
    const confidence = confidenceFor(row, usageCount, classification);
    const parentStats = bridge.parentsByChildInventory.get(identity);
    const usedByProductCount = parentStats?.products.size || 0;
    const usedByPreparationCount = parentStats?.preparations.size || 0;
    const usedByOtherRecipeCount = parentStats?.otherRecipes.size || 0;
    const totalDistinctParents = usedByProductCount + usedByPreparationCount + usedByOtherRecipeCount;
    const childLineCount = classification.linkedRecipeIdentity
      ? (bridge.byRecipeIdentity.get(classification.linkedRecipeIdentity)?.observedIngredientLineCount
        ?? bridge.childLinesByParent.get(classification.linkedRecipeIdentity)
        ?? 0)
      : 0;
    const proposal = {
      proposalId: `proposal:${identity}`,
      status: "proposed",
      verified: false,
      active: false,
      family: classification.family,
      entityClassification: classification.entityClassification,
      linkedRecipeIdentity: classification.linkedRecipeIdentity,
      recipeRecordType: classification.recipeRecordType,
      recordType: row.recordType,
      nativeFoodicsId: row.nativeId,
      identity,
      sku: row.sku || null,
      name: row.name || null,
      observedUnit: row.inventoryIngredientUnitObserved || null,
      storageUnit: row.inventoryStorageUnitObserved || null,
      usageCount,
      confidence,
      nacIngredientId: null,
      humanCode: null,
      ambiguousSku: Boolean(row.sku && ambiguousSkus.has(row.sku)),
      dependencies: {
        childLineCount,
        usedByProductCount,
        usedByPreparationCount,
        usedByOtherRecipeCount,
        isNestedPreparation: Boolean(
          classification.entityClassification === "preparation_or_subrecipe"
          && (usedByPreparationCount > 0 || usedByOtherRecipeCount > 0),
        ),
        isSharedIngredient: totalDistinctParents > 1,
      },
      provenance: {
        sourceFile: row.sourceFile || null,
        sourceObservedAt: row.sourceObservedAt || null,
        sourceSha256: row.sourceSha256 || null,
      },
      ...(classification.recipeProvenance ? { recipeProvenance: classification.recipeProvenance } : {}),
    };
    const nonAutoProposable = classification.entityClassification === "unresolved_entity"
      || classification.entityClassification === "finished_product";
    if (nonAutoProposable || proposal.ambiguousSku || confidence === "low" || confidence === "none") {
      ambiguous.push(proposal);
    } else if (confidence === "high" || confidence === "medium") {
      proposals.push(proposal);
    }
  }
  proposals.sort((left, right) => right.usageCount - left.usageCount || left.identity.localeCompare(right.identity));
  ambiguous.sort((left, right) => left.identity.localeCompare(right.identity));
  const all = [...proposals, ...ambiguous];
  return {
    classification: "PROPOSALS_NOT_APPROVED",
    proposals,
    ambiguousQueue: ambiguous,
    counts: {
      proposals: proposals.length,
      ambiguous: ambiguous.length,
      highConfidence: proposals.filter((row) => row.confidence === "high").length,
      preparations: all.filter((row) => row.family === "preparation").length,
      foodicsPreparations: all.filter((row) => row.recipeRecordType === "foodics_preparation").length,
      foodicsOtherRecipes: all.filter((row) => row.recipeRecordType === "foodics_other_recipe").length,
      rawIngredients: all.filter((row) => row.entityClassification === "raw_ingredient").length,
      supplies: all.filter((row) => row.entityClassification === "supply").length,
      finishedProducts: all.filter((row) => row.entityClassification === "finished_product").length,
      unresolvedEntities: all.filter((row) => row.entityClassification === "unresolved_entity").length,
    },
  };
}

export function applyManagerIngredientDecision({
  registry,
  proposal,
  decision,
  actor,
  at = new Date().toISOString(),
} = {}) {
  const audit = [];
  if (!proposal || !decision?.action || !actor?.role) {
    return { ok: false, reason: "decision_incomplete", registry, audit };
  }
  if (!["ceo", "super_admin", "ops_manager", "branch_manager", "cost_controller"].includes(actor.role)) {
    return { ok: false, reason: "manager_required", registry, audit };
  }
  if (decision.action === "reject") {
    audit.push({
      at,
      actor: actor.email || null,
      role: actor.role,
      action: "reject",
      identity: proposal.identity,
      note: decision.note || null,
    });
    return {
      ok: true,
      status: "rejected",
      record: { ...proposal, status: "rejected", verified: false, active: false },
      registry,
      audit,
    };
  }
  if (decision.action !== "verify") {
    return { ok: false, reason: "unknown_action", registry, audit };
  }
  if (proposal.ambiguousSku && decision.confirmAmbiguous !== true) {
    return { ok: false, reason: "ambiguous_sku", registry, audit };
  }
  if (proposal.entityClassification === "unresolved_entity" || proposal.entityClassification === "finished_product") {
    return { ok: false, reason: "identity_incomplete", registry, audit };
  }
  const next = registry || createIngredientRegistry();
  const created = next.propose({
    id: decision.nacIngredientId,
    family: proposal.family,
    recordType: proposal.recordType,
    nativeFoodicsId: proposal.nativeFoodicsId,
    sku: proposal.sku,
    name: proposal.name,
    verified: true,
  });
  if (created.status === "unresolved") {
    return { ok: false, reason: "identity_incomplete", registry: next, audit };
  }
  audit.push({
    at,
    actor: actor.email || null,
    role: actor.role,
    action: "verify",
    identity: proposal.identity,
    family: created.record.family,
    linkedRecipeIdentity: proposal.linkedRecipeIdentity || null,
    nacIngredientId: created.record.id,
    humanCode: created.record.humanCode,
    note: decision.note || null,
  });
  return {
    ok: true,
    status: "verified",
    record: {
      ...created.record,
      entityClassification: proposal.entityClassification || null,
      linkedRecipeIdentity: proposal.linkedRecipeIdentity || null,
      recipeRecordType: proposal.recipeRecordType || null,
      status: "verified",
      verified: true,
      active: false,
    },
    registry: next,
    audit,
  };
}

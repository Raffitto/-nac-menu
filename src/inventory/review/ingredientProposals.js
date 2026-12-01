/**
 * High-confidence ingredient proposals from typed Foodics identities.
 * Proposals stay inactive and unverified until a manager decides.
 */
import { createIngredientRegistry } from "./ingredientRegistry.js";

function familyFor(record) {
  if (record.recordType === "foodics_preparation") return "preparation";
  if (record.foodicsIsProduct === true) return "supply";
  return "ingredient";
}

function confidenceFor(record, usageCount) {
  if (!record.nativeId || !record.recordType) return "none";
  if (usageCount >= 3 && record.inventoryIngredientUnitObserved) return "high";
  if (usageCount >= 1) return "medium";
  return "low";
}

export function buildHighConfidenceIngredientProposals({ ingredients = [], lines = [] } = {}) {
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
    const usageCount = usage.get(identity) || 0;
    const confidence = confidenceFor(row, usageCount);
    const proposal = {
      proposalId: `proposal:${identity}`,
      status: "proposed",
      verified: false,
      active: false,
      family: familyFor(row),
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
      provenance: {
        sourceFile: row.sourceFile || null,
        sourceObservedAt: row.sourceObservedAt || null,
        sourceSha256: row.sourceSha256 || null,
      },
    };
    if (proposal.ambiguousSku || confidence === "low") ambiguous.push(proposal);
    else if (confidence === "high" || confidence === "medium") proposals.push(proposal);
  }
  proposals.sort((left, right) => right.usageCount - left.usageCount || left.identity.localeCompare(right.identity));
  ambiguous.sort((left, right) => left.identity.localeCompare(right.identity));
  return {
    classification: "PROPOSALS_NOT_APPROVED",
    proposals,
    ambiguousQueue: ambiguous,
    counts: {
      proposals: proposals.length,
      ambiguous: ambiguous.length,
      highConfidence: proposals.filter((row) => row.confidence === "high").length,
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
    nacIngredientId: created.record.id,
    humanCode: created.record.humanCode,
    note: decision.note || null,
  });
  return {
    ok: true,
    status: "verified",
    record: { ...created.record, status: "verified", verified: true, active: false },
    registry: next,
    audit,
  };
}

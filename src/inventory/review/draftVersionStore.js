/**
 * Non-production persistence for explicit recipe draft versions.
 * Drafts never approve, activate, or post consumption.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { evaluateDraftApprovalReadiness, proposeRecipeDraftVersion } from "./recipeDraftVersion.js";
import { canReviewRecipeEvidence } from "./recipeReview.js";

const DEFAULT_PATH = "staging/recipe-evidence/state/recipe-drafts.json";

function emptyState() {
  return { contract: "nac_recipe_draft_store_v1", version: 0, drafts: [], audit: [] };
}

function atomicWrite(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

export function createDraftVersionStore(path = process.env.NAC_RECIPE_DRAFT_STATE || DEFAULT_PATH) {
  function load() {
    if (!existsSync(path)) return emptyState();
    return { ...emptyState(), ...JSON.parse(readFileSync(path, "utf8")) };
  }
  function save(state) {
    atomicWrite(path, state);
    return state;
  }
  return {
    path,
    list() {
      const state = load();
      return { ok: true, drafts: state.drafts, audit: state.audit.slice(0, 50), version: state.version };
    },
    create({
      recipe,
      registry = [],
      mappings = {},
      actor,
      effectiveFrom = null,
      preparationDefinitions = {},
      exceptionQueues = null,
      branchIds = ["khobar"],
    }) {
      const access = canReviewRecipeEvidence({
        role: actor?.role,
        branchIds: actor?.branchIds || branchIds,
        branchId: "khobar",
      });
      if (!access.ok) return { ok: false, reason: access.reason };
      const proposed = proposeRecipeDraftVersion({
        recipe,
        registry,
        mappings,
        actor,
        effectiveFrom,
        preparationDefinitions,
        exceptionQueues,
      });
      if (!proposed.ok) return proposed;
      const approval = evaluateDraftApprovalReadiness({
        draft: proposed.draft,
        role: actor.role,
        branchIds: actor.branchIds || branchIds,
        branchId: "khobar",
        explicitApproval: effectiveFrom ? { confirmed: true, role: actor.role, effectiveFrom } : null,
        registry,
      });
      const state = load();
      const record = {
        ...proposed.draft,
        active: false,
        approved: false,
        consumptionEligible: false,
        approvalPermitted: approval.permitted === true && proposed.draft.readiness === "ready_for_explicit_approval",
        approvalExecuted: false,
      };
      state.drafts.unshift(record);
      state.audit.unshift({
        at: new Date().toISOString(),
        action: "create_draft",
        draftId: record.draftId,
        actor: actor.email || null,
        role: actor.role,
        readiness: record.readiness,
        blockers: record.blockers,
      });
      state.version = (Number(state.version) || 0) + 1;
      save(state);
      return { ok: true, draft: record, approval, writes: 1 };
    },
  };
}

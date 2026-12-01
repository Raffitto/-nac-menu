/**
 * Non-production persistence for ingredient mapping proposals.
 * File-backed local store that mirrors phase623. Verified rows stay inactive.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { applyManagerIngredientDecision, buildHighConfidenceIngredientProposals } from "./ingredientProposals.js";
import { createIngredientRegistry } from "./ingredientRegistry.js";
import { canReviewRecipeEvidence } from "./recipeReview.js";

const DEFAULT_STATE = "staging/recipe-evidence/state/ingredient-proposals.json";

function emptyState() {
  return {
    contract: "nac_ingredient_proposal_store_v1",
    proposals: [],
    ambiguousQueue: [],
    verified: [],
    rejected: [],
    audit: [],
    registry: [],
    seededFrom: null,
  };
}

function atomicWrite(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

export function createProposalStore({
  path = process.env.NAC_INGREDIENT_PROPOSAL_STATE || DEFAULT_STATE,
  readFile = readFileSync,
  writeFile = atomicWrite,
  exists = existsSync,
} = {}) {
  function load() {
    if (!exists(path)) return emptyState();
    return JSON.parse(readFile(path, "utf8"));
  }

  function save(state) {
    writeFile(path, state);
    return state;
  }

  return {
    path,
    load,
    seedFromPackage(packageProposals) {
      const state = load();
      if (state.proposals.length || state.verified.length || state.rejected.length) {
        return { ok: true, seeded: false, counts: counts(state) };
      }
      const next = {
        ...emptyState(),
        proposals: packageProposals.proposals || [],
        ambiguousQueue: packageProposals.ambiguousQueue || [],
        seededFrom: {
          at: new Date().toISOString(),
          proposalCount: (packageProposals.proposals || []).length,
          ambiguousCount: (packageProposals.ambiguousQueue || []).length,
        },
      };
      save(next);
      return { ok: true, seeded: true, counts: counts(next) };
    },
    list({ status = "proposed", query = "", confidence = null } = {}) {
      const state = load();
      const pool = status === "verified"
        ? state.verified
        : status === "rejected"
          ? state.rejected
          : status === "ambiguous"
            ? state.ambiguousQueue
            : state.proposals;
      const needle = String(query || "").trim().toLowerCase();
      const rows = pool.filter((row) => {
        if (confidence && row.confidence !== confidence) return false;
        if (!needle) return true;
        return [row.name, row.sku, row.identity, row.humanCode].filter(Boolean).join(" ").toLowerCase().includes(needle);
      });
      return {
        ok: true,
        status,
        counts: counts(state),
        rows,
        audit: state.audit.slice(0, 100),
      };
    },
    decide({ proposalId, action, actor, confirmAmbiguous = false, note = null, nacIngredientId = null }) {
      const access = canReviewRecipeEvidence({
        role: actor?.role,
        branchIds: actor?.branchIds || [],
        branchId: "khobar",
      });
      if (!access.ok) return { ok: false, reason: access.reason };
      if (!["ceo", "super_admin", "ops_manager", "branch_manager", "cost_controller"].includes(actor?.role)) {
        return { ok: false, reason: "manager_required" };
      }
      const state = load();
      const fromProposed = state.proposals.find((row) => row.proposalId === proposalId);
      const fromAmbiguous = state.ambiguousQueue.find((row) => row.proposalId === proposalId);
      const proposal = fromProposed || fromAmbiguous;
      if (!proposal) return { ok: false, reason: "proposal_not_found" };
      const exceptionIdentity = Boolean(
        fromAmbiguous
        || proposal.ambiguousSku
        || proposal.confidence === "low",
      );
      if (exceptionIdentity && action === "verify" && confirmAmbiguous !== true) {
        return { ok: false, reason: "ambiguous_sku" };
      }
      if (action === "bulk_verify") return { ok: false, reason: "bulk_verify_requires_explicit_items" };

      const registry = createIngredientRegistry(state.registry);
      const result = applyManagerIngredientDecision({
        registry,
        proposal: { family: "ingredient", ...proposal },
        decision: {
          action,
          nacIngredientId: nacIngredientId || (action === "verify" ? randomUUID() : null),
          confirmAmbiguous: confirmAmbiguous || !exceptionIdentity,
          note,
        },
        actor,
      });
      if (!result.ok) return result;

      state.proposals = state.proposals.filter((row) => row.proposalId !== proposalId);
      state.ambiguousQueue = state.ambiguousQueue.filter((row) => row.proposalId !== proposalId);
      if (action === "verify") {
        state.verified.unshift({ ...result.record, proposalId, active: false, status: "verified" });
      } else {
        state.rejected.unshift({ ...proposal, status: "rejected", active: false });
      }
      state.registry = registry.records();
      state.audit = [...result.audit, ...state.audit].slice(0, 5000);
      save(state);
      return {
        ok: true,
        status: result.status,
        record: result.record,
        counts: counts(state),
        active: false,
      };
    },
    bulkDecide({ proposalIds = [], action, actor, confirmAmbiguous = false }) {
      if (action !== "reject" && action !== "verify") return { ok: false, reason: "unknown_action" };
      const results = [];
      for (const proposalId of proposalIds) {
        const state = load();
        const inAmbiguous = state.ambiguousQueue.some((row) => row.proposalId === proposalId);
        const proposal = [...state.proposals, ...state.ambiguousQueue].find((row) => row.proposalId === proposalId);
        const exceptionIdentity = Boolean(
          inAmbiguous
          || proposal?.ambiguousSku
          || proposal?.confidence === "low",
        );
        if (action === "verify" && exceptionIdentity && confirmAmbiguous !== true) {
          results.push({ proposalId, ok: false, reason: "ambiguous_sku" });
          continue;
        }
        results.push({ proposalId, ...this.decide({ proposalId, action, actor, confirmAmbiguous, note: `bulk_${action}` }) });
      }
      return { ok: true, results, counts: counts(load()) };
    },
    mappings() {
      const state = load();
      const map = {};
      for (const row of state.verified) {
        map[row.recordType ? `${row.recordType}:${row.nativeFoodicsId}` : row.identity] = {
          nacIngredientId: row.id,
          humanCode: row.humanCode,
          active: false,
        };
      }
      return map;
    },
  };
}

function counts(state) {
  return {
    proposed: state.proposals.length,
    ambiguous: state.ambiguousQueue.length,
    verified: state.verified.length,
    rejected: state.rejected.length,
    audit: state.audit.length,
  };
}

export function seedProposalsIfNeeded(store, packagePath = "staging/recipe-evidence/2026-12-02/ingredient-proposals.json") {
  if (!existsSync(packagePath)) {
    return { ok: false, reason: "package_missing" };
  }
  const document = JSON.parse(readFileSync(packagePath, "utf8"));
  return store.seedFromPackage(document);
}

export function packageFingerprint(path = "staging/recipe-evidence/2026-12-02/ingredient-proposals.json") {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export { buildHighConfidenceIngredientProposals };

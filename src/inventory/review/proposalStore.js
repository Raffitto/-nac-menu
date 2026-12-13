/**
 * Non-production persistence for ingredient mapping proposals.
 * File-backed local store that mirrors phase623. Verified rows stay inactive.
 * Exclusive lock + version CAS prevent concurrent duplicate verifies.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { applyManagerIngredientDecision, buildHighConfidenceIngredientProposals } from "./ingredientProposals.js";
import { createIngredientRegistry } from "./ingredientRegistry.js";
import { canReviewRecipeEvidence } from "./recipeReview.js";

const DEFAULT_STATE = "staging/recipe-evidence/state/ingredient-proposals.json";

function emptyState() {
  return {
    contract: "nac_ingredient_proposal_store_v1",
    version: 0,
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
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* busy wait for short lock contention only */
  }
}

function withExclusiveLock(path, fn, { timeoutMs = 5000 } = {}) {
  const lockPath = `${path}.lock`;
  mkdirSync(dirname(path), { recursive: true });
  const started = Date.now();
  let fd = null;
  while (fd == null) {
    try {
      fd = openSync(lockPath, "wx");
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      if (Date.now() - started > timeoutMs) {
        return { ok: false, reason: "proposal_conflict" };
      }
      sleepSync(15);
    }
  }
  try {
    return fn();
  } finally {
    try { closeSync(fd); } catch { /* ignore */ }
    try { unlinkSync(lockPath); } catch { /* ignore */ }
  }
}

export function createProposalStore({
  path = process.env.NAC_INGREDIENT_PROPOSAL_STATE || DEFAULT_STATE,
  readFile = readFileSync,
  writeFile = atomicWrite,
  exists = existsSync,
} = {}) {
  function load() {
    if (!exists(path)) return emptyState();
    const loaded = JSON.parse(readFile(path, "utf8"));
    return { ...emptyState(), ...loaded, version: Number(loaded.version) || 0 };
  }

  function save(state) {
    writeFile(path, state);
    return state;
  }

  return {
    path,
    load,
    seedFromPackage(packageProposals) {
      return withExclusiveLock(path, () => {
        const state = load();
        if (state.proposals.length || state.verified.length || state.rejected.length) {
          return { ok: true, seeded: false, counts: counts(state) };
        }
        const next = {
          ...emptyState(),
          version: 1,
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
      });
    },
    list({ status = "proposed", query = "", confidence = null, family = null } = {}) {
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
        if (family && row.family !== family) return false;
        if (!needle) return true;
        return [row.name, row.sku, row.identity, row.humanCode, row.linkedRecipeIdentity].filter(Boolean).join(" ").toLowerCase().includes(needle);
      });
      return {
        ok: true,
        status,
        counts: counts(state),
        rows,
        audit: state.audit.slice(0, 100),
        version: state.version,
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
      if (action === "bulk_verify") return { ok: false, reason: "bulk_verify_requires_explicit_items" };

      return withExclusiveLock(path, () => {
        const state = load();
        const fromProposed = state.proposals.find((row) => row.proposalId === proposalId);
        const fromAmbiguous = state.ambiguousQueue.find((row) => row.proposalId === proposalId);
        const proposal = fromProposed || fromAmbiguous;
        if (!proposal) {
          if (state.verified.some((row) => row.proposalId === proposalId) || state.rejected.some((row) => row.proposalId === proposalId)) {
            return { ok: false, reason: "proposal_conflict" };
          }
          return { ok: false, reason: "proposal_not_found" };
        }
        const identityKey = proposal.recordType && proposal.nativeFoodicsId
          ? `${proposal.recordType}:${proposal.nativeFoodicsId}`
          : proposal.identity;
        if (action === "verify" && state.verified.some((row) => {
          const key = row.recordType && row.nativeFoodicsId
            ? `${row.recordType}:${row.nativeFoodicsId}`
            : row.identity;
          return key === identityKey;
        })) {
          return { ok: false, reason: "proposal_conflict" };
        }
        const exceptionIdentity = Boolean(
          fromAmbiguous
          || proposal.ambiguousSku
          || proposal.confidence === "low"
          || proposal.confidence === "none"
          || proposal.entityClassification === "unresolved_entity"
          || proposal.entityClassification === "finished_product",
        );
        if (exceptionIdentity && action === "verify" && confirmAmbiguous !== true) {
          return { ok: false, reason: "ambiguous_sku" };
        }

        const registry = createIngredientRegistry(state.registry);
        const normalizedProposal = (
          proposal.entityClassification === "unresolved_entity"
          || proposal.entityClassification === "finished_product"
        )
          ? proposal
          : { family: "ingredient", ...proposal };
        const result = applyManagerIngredientDecision({
          registry,
          proposal: normalizedProposal,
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
        state.version = (Number(state.version) || 0) + 1;
        save(state);
        return {
          ok: true,
          status: result.status,
          record: result.record,
          counts: counts(state),
          active: false,
          version: state.version,
        };
      });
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
          || proposal?.confidence === "low"
          || proposal?.confidence === "none"
          || proposal?.entityClassification === "unresolved_entity"
          || proposal?.entityClassification === "finished_product",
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
          family: row.family || null,
          entityClassification: row.entityClassification || null,
          linkedRecipeIdentity: row.linkedRecipeIdentity || null,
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

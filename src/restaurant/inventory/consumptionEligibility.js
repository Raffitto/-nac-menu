/**
 * Operational consumption is allowed only from explicitly approved snapshots.
 * Recovered evidence never posts stock.
 */
import { financialRefundRestoresStock, planKitchenConsumption } from "./kitchenConsumption.js";

const AUTHORIZED_CONSUMPTION_SOURCES = new Set(["synthetic_approved_fixture", "nac_khobar_staging"]);

/**
 * Derive consumption source from snapshot metadata. Missing provenance is never synthetic.
 */
export function resolveConsumptionSource(document = null) {
  if (!document || typeof document !== "object") return "unknown";
  const tagged = document.consumptionSource
    || document.source
    || document.provenance?.consumptionSource
    || null;
  if (tagged === "synthetic_approved_fixture") return "synthetic_approved_fixture";
  if (tagged === "nac_khobar_staging") return "nac_khobar_staging";
  if (tagged === "recovered_evidence") return "recovered_evidence";
  return "unknown";
}

export function consumptionEligibility({
  recipe,
  source = "unknown",
  stageRecipeSplit = false,
  handoffRequired = false,
  handoffConfirmed = false,
} = {}) {
  const blockers = [];
  if (source === "recovered_evidence") blockers.push("recovered_evidence_unapproved");
  else if (!AUTHORIZED_CONSUMPTION_SOURCES.has(source)) blockers.push("consumption_source_untrusted");
  if (!recipe || recipe.approved !== true) blockers.push("recipe_not_approved");
  if (handoffRequired && !handoffConfirmed) blockers.push("runner_handoff_required");
  if (stageRecipeSplit === false && handoffRequired) blockers.push("stage_recipe_not_split");
  return {
    eligible: blockers.length === 0,
    blockers,
    postsStock: false,
    refundRestoresStock: financialRefundRestoresStock(),
  };
}

export function planEligibleKitchenConsumption(input = {}) {
  const gate = consumptionEligibility({
    recipe: input.recipe,
    source: input.source,
    stageRecipeSplit: input.stageRecipeSplit,
    handoffRequired: input.handoffRequired,
    handoffConfirmed: input.handoffConfirmed,
  });
  if (!gate.eligible) {
    return {
      post: false,
      reason: gate.blockers[0],
      movements: [],
      eligibility: gate,
    };
  }
  const planned = planKitchenConsumption(input);
  return { ...planned, eligibility: gate };
}

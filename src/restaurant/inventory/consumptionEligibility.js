/**
 * Operational consumption is allowed only from explicitly approved snapshots.
 * Recovered evidence never posts stock.
 */
import { financialRefundRestoresStock, planKitchenConsumption } from "./kitchenConsumption.js";

export function consumptionEligibility({
  recipe,
  source = "unknown",
  stageRecipeSplit = false,
  handoffRequired = false,
  handoffConfirmed = false,
} = {}) {
  const blockers = [];
  if (source === "recovered_evidence") blockers.push("recovered_evidence_unapproved");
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

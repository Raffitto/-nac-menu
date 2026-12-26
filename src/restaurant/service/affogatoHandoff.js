/**
 * Affogato is one charge with Kitchen then Bar. Bar becomes actionable only
 * after a runner confirms the physical Kitchen-to-Bar handoff.
 */

export function affogatoRequiresRunnerHandoff(stages = []) {
  if (!Array.isArray(stages) || stages.length < 2) return false;
  const kitchen = stages.find((stage) => (stage.station || stage.station_code) === "kitchen");
  const bar = stages.find((stage) => (stage.station || stage.station_code) === "bar");
  return Boolean(kitchen && bar);
}

/** True only after Kitchen completes and before runner confirms the physical pass. */
export function affogatoNeedsRunnerHandoff(stages = [], handoff = null) {
  if (!affogatoRequiresRunnerHandoff(stages)) return false;
  if (stages.some((stage) => stage.status === "cancelled")) return false;
  const kitchen = stages.find((stage) => (stage.station || stage.station_code) === "kitchen");
  if ((kitchen?.status || "waiting") !== "complete") return false;
  return handoff?.confirmed !== true;
}

export function canAdvanceAffogatoStage({
  stages = [],
  nextStation,
  role,
  handoffConfirmed = false,
} = {}) {
  if (!affogatoRequiresRunnerHandoff(stages)) {
    return { ok: true, reason: null };
  }
  if (stages.some((stage) => stage.status === "cancelled")) {
    return { ok: false, reason: "item_not_found" };
  }
  if (nextStation !== "bar") return { ok: true, reason: null };
  // Station role is enforced by the server. This gate only blocks premature Bar work.
  if (handoffConfirmed === true) return { ok: true, reason: null };
  return { ok: false, reason: "runner_handoff_required" };
}

export function recordAffogatoHandoff({
  orderItemId,
  role,
  at = new Date().toISOString(),
} = {}) {
  if (!orderItemId) return { ok: false, reason: "item_required" };
  if (!["runner", "food_runner", "manager", "administrator", "supervisor"].includes(role)) {
    return { ok: false, reason: "runner_required" };
  }
  return {
    ok: true,
    handoff: {
      orderItemId,
      confirmed: true,
      confirmedByRole: role,
      confirmedAt: at,
      event: "kitchen_to_bar_runner_handoff",
    },
  };
}

export function preparationLabelWithHandoff(stages = [], handoff = null) {
  if (!stages.length) return null;
  if (stages.some((stage) => stage.status === "cancelled")) return "Cancelled";
  const kitchen = stages.find((stage) => (stage.station || stage.station_code) === "kitchen");
  const bar = stages.find((stage) => (stage.station || stage.station_code) === "bar");
  const kitchenStatus = kitchen?.status || "waiting";
  const barStatus = bar?.status || "waiting";
  if (kitchenStatus === "preparing") return "Kitchen preparing";
  if (kitchenStatus !== "complete") return "Waiting for Kitchen";
  if (!handoff?.confirmed) return "Waiting for runner handoff";
  if (barStatus === "preparing") return "Bar preparing";
  if (barStatus !== "complete") return "Ready for Bar";
  return "Completed";
}

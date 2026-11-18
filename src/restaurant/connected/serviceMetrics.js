/** Pure service measures. Missing timestamps stay missing. No score is calculated. */

export const POLICY_KEYS = Object.freeze([
  "seat_without_order",
  "kitchen_accept",
  "food_prep",
  "drink_prep",
  "ready_collect",
  "assist_ack",
  "bill_request",
  "cleaning",
  "reservation_approach",
  "task_unresolved",
  "escalate_supervisor",
  "escalate_manager",
]);

export const POLICY_DEFAULTS = Object.freeze({
  seat_without_order: 600,
  kitchen_accept: 180,
  food_prep: 900,
  drink_prep: 480,
  ready_collect: 180,
  assist_ack: 120,
  bill_request: 300,
  cleaning: 600,
  reservation_approach: 1800,
  task_unresolved: 900,
  escalate_supervisor: 180,
  escalate_manager: 420,
});

const FINANCIAL_REJECTIONS = new Set([
  "overpayment",
  "bill_not_open",
  "bill_not_found",
  "amount_invalid",
  "tender_not_configured",
  "balance_unexplained",
  "refund_exceeds_payment",
  "payment_not_found",
  "role_forbidden",
]);

export function paymentRejectionAudited(reason) {
  return FINANCIAL_REJECTIONS.has(String(reason || ""));
}

export function stationClass(stationCode, stationName) {
  const value = `${stationCode || ""} ${stationName || ""}`.toLowerCase();
  if (!value.trim()) return "unassigned";
  if (value.includes("bar") || value.includes("coffee") || value.includes("beverage") || value.includes("drink")) return "drink";
  return "food";
}

export function averageSeconds(samples) {
  const usable = (samples || []).filter((value) => Number.isFinite(value) && value >= 0);
  if (!usable.length) return { averageSeconds: null, samples: 0 };
  const total = usable.reduce((sum, value) => sum + value, 0);
  return { averageSeconds: Math.round(total / usable.length), samples: usable.length };
}

export function escalationLevel(ageSeconds, policy, resolved) {
  if (resolved || !Number.isFinite(ageSeconds) || ageSeconds < 0) return null;
  if (ageSeconds >= Number(policy.escalate_manager)) return "manager";
  if (ageSeconds >= Number(policy.escalate_supervisor)) return "supervisor";
  if (ageSeconds >= Number(policy.ready_collect)) return "watch";
  return null;
}

export function pairSeconds(start, end) {
  const from = start ? new Date(start).getTime() : NaN;
  const to = end ? new Date(end).getTime() : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
  return Math.round((to - from) / 1000);
}

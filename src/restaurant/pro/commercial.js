/**
 * Commercial figures from supplied transactions.
 * Missing capacity, cost, or history stays missing.
 * A synthetic forecast must say so.
 */

const FINANCIAL_ACTIONS = new Set(["refund", "discount", "price_change", "complimentary", "payment"]);

export function salesSummary(transactions = []) {
  const rows = transactions.filter((row) => row && row.voided !== true);
  if (!rows.length) {
    return { ok: true, count: 0, grossMinor: 0, source: "no_transactions_in_selection", simulated: null };
  }
  const grossMinor = rows.reduce((sum, row) => sum + (Number.isInteger(row.amountMinor) ? row.amountMinor : 0), 0);
  const missingAmount = rows.some((row) => !Number.isInteger(row.amountMinor));
  const guests = rows.reduce((sum, row) => sum + (Number.isInteger(row.covers) ? row.covers : 0), 0);
  const coversRecorded = rows.every((row) => Number.isInteger(row.covers));
  return {
    ok: true,
    count: rows.length,
    grossMinor: missingAmount ? null : grossMinor,
    grossStatus: missingAmount ? "amount_not_recorded" : "recorded",
    averageCheckMinor: missingAmount || !rows.length ? null : Math.round(grossMinor / rows.length),
    spendPerGuestMinor: !coversRecorded || guests < 1 || missingAmount ? null : Math.round(grossMinor / guests),
    spendPerGuestStatus: coversRecorded && guests > 0 && !missingAmount ? "recorded" : "covers_not_recorded",
    simulated: rows.every((row) => row.simulated === true),
    production: rows.some((row) => row.simulated === false),
  };
}

export function revenuePerSeatHour({ grossMinor, seats, openMinutes } = {}) {
  if (!Number.isInteger(grossMinor) || !Number.isInteger(seats) || seats < 1 || !Number.isInteger(openMinutes) || openMinutes < 1) {
    return { ok: false, reason: "capacity_not_verified", valueMinor: null };
  }
  return { ok: true, valueMinor: Math.round(grossMinor / (seats * (openMinutes / 60))), seats, openMinutes };
}

export function forecastFromObservations(observations = [], { synthetic = false } = {}) {
  const values = observations.filter((value) => Number.isFinite(value));
  if (values.length < 8) {
    return {
      ok: false,
      reason: "insufficient_observations",
      observations: values.length,
      required: 8,
      synthetic: synthetic === true,
      decision: "recommendation_only",
    };
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    ok: true,
    method: "arithmetic_mean",
    expected: Math.round(mean),
    observations: values.length,
    synthetic: synthetic === true,
    label: synthetic ? "synthetic_demonstration" : "observed_mean",
    decision: "recommendation_only",
  };
}

export function suggestPairings(history = [], { unavailable = [], allergens = [] } = {}) {
  const blocked = new Set(unavailable);
  const avoid = new Set(allergens.map((value) => String(value).toLowerCase()));
  const counts = new Map();
  history.forEach((row) => {
    if (!row?.fromId || !row?.toId || row.count < 2) return;
    if (row.evidence !== "recorded_orders") return;
    counts.set(`${row.fromId}→${row.toId}`, row);
  });
  return [...counts.values()].filter((row) => {
    if (blocked.has(row.toId)) return false;
    const tags = (row.allergenTags || []).map((tag) => String(tag).toLowerCase());
    return !tags.some((tag) => avoid.has(tag));
  }).map((row) => ({
    fromId: row.fromId,
    toId: row.toId,
    count: row.count,
    evidence: "recorded_orders",
    autoAdd: false,
    priceChange: false,
  }));
}

export function previewAutomation(rule, context = {}) {
  if (!rule || rule.status === "paused") return { ok: true, fired: false, reason: "paused" };
  if (FINANCIAL_ACTIONS.has(rule.action)) return { ok: false, reason: "financial_action_forbidden", writes: 0 };
  const met = rule.when === context.event;
  if (!met) return { ok: true, fired: false, reason: "condition_not_met", writes: 0 };
  if (rule.status !== "active") return { ok: true, fired: false, preview: true, action: rule.action, writes: 0 };
  return { ok: true, fired: true, action: rule.action, recipient: rule.recipient || null, writes: 0, duplicateKey: `${rule.id}:${context.entityId || "none"}` };
}

export function prioritizeTicket({ allergy = false, urgent = false, elapsedSeconds = null, targetSeconds = null, held = false } = {}) {
  if (held) return { priority: "held", reason: "course_not_fired", escalate: false };
  if (allergy) return { priority: "allergy", reason: "documented_allergy", escalate: false };
  if (urgent) return { priority: "urgent", reason: "marked_urgent", escalate: false };
  if (!Number.isFinite(elapsedSeconds) || !Number.isFinite(targetSeconds)) {
    return { priority: "normal", reason: "timer_not_recorded", escalate: false };
  }
  if (elapsedSeconds > targetSeconds) return { priority: "late", reason: "past_preparation_target", escalate: true };
  return { priority: "normal", reason: "within_target", escalate: false };
}

/**
 * Phase 4 decisions.
 * A missing duration, price, or permission stays a refusal.
 * These functions do not write.
 */

const ADJUSTABLE = new Set(["booked", "arrived"]);
const LOCKED_SETTINGS = new Set(["brand", "name", "currency", "tax", "vat"]);
const ALLOWED_SETTINGS = new Set(["timezone", "language", "logo_color", "preparation_threshold_minutes", "notification_policy"]);

export function strictWindow(row) {
  if (!row || !Number.isInteger(row.durationMinutes) || row.durationMinutes < 15 || row.durationMinutes > 300) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date || "") || !/^\d{2}:\d{2}$/.test(row.time || "")) return null;
  const start = Date.parse(`${row.date}T${row.time}:00`);
  if (!Number.isFinite(start)) return null;
  return { start, end: start + row.durationMinutes * 60000 };
}

export function timeChangeAllowed({ reservation, nextTime, nextDuration, others = [] } = {}) {
  if (!reservation || !ADJUSTABLE.has(reservation.status)) {
    return { ok: false, reason: "reservation_not_adjustable", writes: 0 };
  }
  const duration = Number.isInteger(nextDuration) ? nextDuration : reservation.durationMinutes;
  const candidate = { ...reservation, time: nextTime, durationMinutes: duration };
  const window = strictWindow(candidate);
  if (!window) return { ok: false, reason: "duration_required", writes: 0 };
  const conflict = others.some((other) => {
    if (!other || other.id === reservation.id || other.tableId !== reservation.tableId) return false;
    if (!ADJUSTABLE.has(other.status) && other.status !== "seated") return false;
    const otherWindow = strictWindow(other);
    if (!otherWindow) return false;
    return window.start < otherWindow.end && otherWindow.start < window.end;
  });
  if (conflict) return { ok: false, reason: "table_conflict", writes: 0 };
  return { ok: true, time: nextTime, durationMinutes: duration, writes: 1, financialWrites: 0 };
}

export function verifiedSeatChange({ seats } = {}) {
  if (!Number.isInteger(seats) || seats < 1 || seats > 30) {
    return { ok: false, reason: "verified_seats_required", copiesOperationalEstimate: false };
  }
  return { ok: true, seats, copiesOperationalEstimate: false, financialWrites: 0 };
}

export function serviceStep({ status, collectedAt = null, deliveredAt = null, step, finalized = false } = {}) {
  if (finalized) return { ok: false, reason: "bill_finalized", financialWrites: 0 };
  if (step === "accept") {
    if (collectedAt || deliveredAt || status !== "queued") return { ok: false, reason: "accept_not_allowed", financialWrites: 0 };
    return { ok: true, nextStatus: "accepted", financialWrites: 0 };
  }
  if (step === "prepare") {
    if (collectedAt || deliveredAt || status !== "accepted") return { ok: false, reason: "prepare_not_allowed", financialWrites: 0 };
    return { ok: true, nextStatus: "preparing", financialWrites: 0 };
  }
  if (step === "ready") {
    if (collectedAt || deliveredAt || status !== "preparing") return { ok: false, reason: "ready_not_allowed", financialWrites: 0 };
    return { ok: true, nextStatus: "ready", financialWrites: 0 };
  }
  if (step === "remake") {
    if (!status || status === "cancelled") {
      return { ok: false, reason: "remake_not_allowed", amountMinor: 0, createsRevenue: false, financialWrites: 0 };
    }
    return { ok: true, amountMinor: 0, createsRevenue: false, financialWrites: 0, nextStatus: status };
  }
  if (step === "collect") {
    if (collectedAt) return { ok: false, reason: "already_collected", financialWrites: 0 };
    if (status !== "ready") return { ok: false, reason: "not_ready", financialWrites: 0 };
    return { ok: true, nextStatus: "ready", markCollected: true, financialWrites: 0 };
  }
  if (step === "deliver") {
    if (deliveredAt) return { ok: false, reason: "already_delivered", financialWrites: 0 };
    if (!collectedAt || status !== "ready") return { ok: false, reason: "collection_required", financialWrites: 0 };
    return { ok: true, nextStatus: "served", markDelivered: true, financialWrites: 0 };
  }
  if (step === "recall") {
    if (collectedAt || deliveredAt) return { ok: false, reason: "recall_not_allowed", financialWrites: 0 };
    if (!["accepted", "preparing", "ready"].includes(status)) return { ok: false, reason: "recall_not_allowed", financialWrites: 0 };
    return { ok: true, nextStatus: "queued", financialWrites: 0 };
  }
  return { ok: false, reason: "step_invalid", financialWrites: 0 };
}

export function mergePlan({ keeper, duplicate } = {}) {
  if (!keeper?.id || !duplicate?.id || keeper.id === duplicate.id) {
    return { ok: false, reason: "merge_target_required", financialWrites: 0 };
  }
  if (keeper.retiredAt || duplicate.retiredAt) return { ok: false, reason: "profile_retired", financialWrites: 0 };
  if (keeper.branchId && duplicate.branchId && keeper.branchId !== duplicate.branchId) {
    return { ok: false, reason: "branch_mismatch", financialWrites: 0 };
  }
  return { ok: true, financialWrites: 0, reassignReservations: true, retireDuplicate: true };
}

export function settingDecision(key) {
  if (LOCKED_SETTINGS.has(key) || key === "tax_rate") {
    return { ok: false, reason: key === "tax_rate" ? "tax_change_not_effective_dated" : "nac_configuration_locked", writes: 0, rewritesFinancialHistory: false };
  }
  if (!ALLOWED_SETTINGS.has(key)) return { ok: false, reason: "setting_not_configurable", writes: 0 };
  return { ok: true, writes: 1, rewritesFinancialHistory: false };
}

export function repeatChoice(decision) {
  if (decision?.reason === "price_changed") {
    return { needsDecision: true, staged: false, previousUnit: decision.previousUnit, currentUnit: decision.currentUnit };
  }
  return { needsDecision: false, staged: decision?.ok === true };
}

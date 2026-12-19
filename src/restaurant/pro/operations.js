/**
 * Phase 2 operating rules.
 * Spend and notes follow the signed-in role.
 * A remake never carries a charge.
 */

const SERVICE_FIELDS = ["dietary", "allergies", "seating", "vip", "birthday", "anniversary", "communication", "notes", "serviceRecovery"];

export function presentGuest(row, role) {
  if (!row) return { ok: false, reason: "guest_not_recorded" };
  const manager = role === "manager" || role === "administrator";
  const host = role === "host";
  const waiter = role === "waiter";
  if (!manager && !host && !waiter) return { ok: false, reason: "guest_profile_restricted" };
  const profile = {
    id: row.id,
    name: row.name,
    recorded: {},
    inferredDishes: row.inferredDishes || [],
    inferredLabel: "inferred_from_orders",
    visits: manager || host ? row.visits ?? null : null,
    noShows: manager || host ? row.noShows ?? null : null,
    reservations: manager || host ? (row.reservations || []) : [],
    spendMinor: manager && row.linkedPayments !== 0 && Number.isInteger(row.spendMinor) ? row.spendMinor : null,
    spendStatus: !manager ? "hidden" : row.linkedPayments === 0 ? "no_linked_payments" : Number.isInteger(row.spendMinor) ? "simulated_payments" : "not_recorded",
    phone: manager || host ? (row.phone || null) : null,
  };
  const source = {
    dietary: row.dietary,
    allergies: row.allergies,
    seating: row.seating_preference || row.seating,
    vip: row.vip,
    birthday: row.birthday,
    anniversary: row.anniversary,
    communication: row.communication,
    notes: row.notes,
    serviceRecovery: row.service_recovery || row.serviceRecovery,
  };
  const keys = waiter ? ["dietary", "allergies", "seating", "vip"] : SERVICE_FIELDS;
  keys.forEach((key) => {
    if (source[key]) profile.recorded[key] = source[key];
  });
  if (manager && row.management_notes) profile.recorded.managementNotes = row.management_notes;
  return { ok: true, profile };
}

export function hourlySales(payments = []) {
  const buckets = new Map();
  let missing = 0;
  payments.forEach((row) => {
    if (!Number.isInteger(row.amountMinor) || !row.createdAt) {
      missing += 1;
      return;
    }
    const hour = String(row.createdAt).slice(0, 13);
    const current = buckets.get(hour) || { hour, count: 0, amountMinor: 0 };
    current.count += 1;
    current.amountMinor += row.amountMinor;
    buckets.set(hour, current);
  });
  return {
    definition: "Sum of recorded payment amounts grouped by the payment timestamp hour.",
    provenance: "restaurant_payments",
    simulated: payments.every((row) => row.testMode !== false),
    missingAmounts: missing,
    hours: [...buckets.values()],
  };
}

export function waitRange(observedTurnMinutes = []) {
  const samples = observedTurnMinutes.filter((value) => Number.isFinite(value) && value > 0);
  if (samples.length < 5) {
    return { ok: false, reason: "turnover_observations_insufficient", samples: samples.length, required: 5, minutes: null };
  }
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    ok: true,
    lowMinutes: sorted[0],
    highMinutes: sorted[sorted.length - 1],
    samples: sorted.length,
    decision: "reception_decides",
  };
}

export function remakeRequest({ itemId, reason }) {
  const text = String(reason || "").trim();
  if (!itemId || !text) return { ok: false, reason: "remake_details_required", amountMinor: 0 };
  return { ok: true, itemId, reason: text.slice(0, 140), amountMinor: 0, createsRevenue: false };
}

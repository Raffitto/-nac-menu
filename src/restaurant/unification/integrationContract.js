export const FINANCIAL_SOURCES = Object.freeze({
  restaurant_simulated: Object.freeze({ recognizedRevenue: false, testMode: true, foodics: false }),
  restaurant_operational: Object.freeze({ recognizedRevenue: false, testMode: false, foodics: false }),
  foodics_historical: Object.freeze({ recognizedRevenue: false, testMode: false, foodics: true }),
  refund: Object.freeze({ recognizedRevenue: false, originalPreserved: true }),
  reversal: Object.freeze({ recognizedRevenue: false, originalPreserved: true }),
});

const SOURCE = FINANCIAL_SOURCES;

export function classifyFinancialEvent(event = {}) {
  if (event.testMode === true || event.test_mode === true) {
    return { ...SOURCE.restaurant_simulated, source: "restaurant_simulated", amountMinor: integerOrNull(event.amountMinor ?? event.amount_minor) };
  }
  if (event.foodicsId || event.foodics_native_id || event.source === "foodics") {
    return { ...SOURCE.foodics_historical, source: "foodics_historical", amountMinor: integerOrNull(event.amountMinor ?? event.amount_minor) };
  }
  if (event.kind === "refund" || event.kind === "reversal") {
    return {
      ...SOURCE[event.kind],
      source: event.kind,
      sourceId: event.sourceId || event.id || null,
      reversesId: event.reversesEntryId || event.reverses_entry_id || event.paymentId || event.payment_id || null,
      amountMinor: integerOrNull(event.amountMinor ?? event.amount_minor),
    };
  }
  return { ...SOURCE.restaurant_operational, source: "restaurant_operational", amountMinor: integerOrNull(event.amountMinor ?? event.amount_minor) };
}

export function eventIdentity(event = {}) {
  const classified = classifyFinancialEvent(event);
  const sourceId = event.sourceId || event.id || event.idempotencyKey || event.idempotency_key || null;
  if (!sourceId) return null;
  return `${classified.source}:${sourceId}:${event.kind || "event"}`;
}

export function dedupeFinancialEvents(events = []) {
  const seen = new Set();
  const kept = [];
  for (const event of events) {
    const key = eventIdentity(event);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    kept.push(event);
  }
  return kept;
}

export function serviceDay(event = {}) {
  if (!event.serviceDate) return { status: "not_configured", date: null };
  return { status: "recorded", date: event.serviceDate };
}

function integerOrNull(value) {
  return Number.isInteger(value) ? value : null;
}

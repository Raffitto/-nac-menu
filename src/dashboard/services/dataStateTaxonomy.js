/**
 * Honest NAC data-state taxonomy.
 * 0 is a verified zero. Missing, failed, stale, and unreconciled never render as 0.
 */

export const DATA_STATES = Object.freeze({
  LIVE: "live",
  ZERO: "zero",
  STALE: "stale",
  PARTIAL: "partial",
  UNRECONCILED: "unreconciled",
  UNAVAILABLE: "unavailable",
});

export const DATA_STATE_LABELS = Object.freeze({
  live: "Live / Verified",
  zero: "Verified zero",
  stale: "Stale",
  partial: "Partial",
  unreconciled: "Unreconciled",
  unavailable: "Unavailable / Missing",
});

export function classifyDataState({
  value,
  available = true,
  failed = false,
  stale = false,
  partial = false,
  unreconciled = false,
  lastUpdated = null,
} = {}) {
  if (failed || available === false || value === undefined) {
    return {
      state: DATA_STATES.UNAVAILABLE,
      label: DATA_STATE_LABELS.unavailable,
      displayValue: null,
      lastUpdated: lastUpdated || null,
    };
  }
  if (value === null) {
    return {
      state: DATA_STATES.UNAVAILABLE,
      label: DATA_STATE_LABELS.unavailable,
      displayValue: null,
      lastUpdated: lastUpdated || null,
    };
  }
  if (unreconciled) {
    return {
      state: DATA_STATES.UNRECONCILED,
      label: DATA_STATE_LABELS.unreconciled,
      displayValue: value,
      lastUpdated: lastUpdated || null,
    };
  }
  if (partial) {
    return {
      state: DATA_STATES.PARTIAL,
      label: lastUpdated ? "Partial · " + lastUpdated : DATA_STATE_LABELS.partial,
      displayValue: value,
      lastUpdated: lastUpdated || null,
    };
  }
  if (stale) {
    return {
      state: DATA_STATES.STALE,
      label: lastUpdated ? "Stale · " + lastUpdated : DATA_STATE_LABELS.stale,
      displayValue: value,
      lastUpdated: lastUpdated || null,
    };
  }
  if (value === 0) {
    return {
      state: DATA_STATES.ZERO,
      label: DATA_STATE_LABELS.zero,
      displayValue: 0,
      lastUpdated: lastUpdated || null,
    };
  }
  return {
    state: DATA_STATES.LIVE,
    label: DATA_STATE_LABELS.live,
    displayValue: value,
    lastUpdated: lastUpdated || null,
  };
}

export function formatDataStateValue(classified, formatter) {
  if (!classified || classified.state === DATA_STATES.UNAVAILABLE || classified.displayValue === null) {
    return "Unavailable";
  }
  if (typeof formatter === "function") return formatter(classified.displayValue);
  return String(classified.displayValue);
}

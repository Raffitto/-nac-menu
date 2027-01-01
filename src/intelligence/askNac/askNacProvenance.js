/**
 * Ask NAC provenance badges derived only from returned source metadata.
 * Never invents Actual/Theoretical/Estimated/Missing/Stale.
 */

export const ASK_NAC_CLASSIFICATIONS = Object.freeze([
  "Actual",
  "Theoretical",
  "Estimated",
  "Missing",
  "Stale",
]);

function textOf(value) {
  return String(value || "").trim();
}

function hasVerifiedMetric(response) {
  return (response?.keyMetrics || []).some((metric) => metric && (metric.value === 0 || metric.value));
}

export function classifyAskNacProvenance(response = {}) {
  const contract = response.coverageContract || {};
  const confidence = response.dataConfidence || {};
  const basis = [
    response.classification,
    response.dataClassification,
    confidence.classification,
    confidence.basis,
    confidence.kind,
  ].map(textOf).join(" ").toLowerCase();

  if (/\btheoretical\b/.test(basis)) return "Theoretical";
  if (/\bestimat/.test(basis)) return "Estimated";

  const coverage = textOf(contract.coverageStatus || confidence.coverageStatus).toUpperCase();
  const freshness = textOf(
    confidence.freshness
    || response.freshness
    || contract.freshness
    || "",
  ).toLowerCase();

  if (
    coverage === "NO_DATA"
    || response.answerType === "missing_data"
    || response.answerType === "MISSING_DATA"
    || ((response.missingData || []).length && !hasVerifiedMetric(response))
  ) {
    return "Missing";
  }

  if (coverage === "SOURCE_DELAYED" || freshness.includes("stale")) return "Stale";
  if (coverage === "COMPLETE" || hasVerifiedMetric(response) || response.confidence === "high") return "Actual";
  if (coverage === "PARTIAL" || coverage === "CURRENT_DAY_NOT_COMPLETE") {
    return hasVerifiedMetric(response) ? "Actual" : "Missing";
  }
  return hasVerifiedMetric(response) ? "Actual" : "Missing";
}

export function buildAskNacProvenance(response = {}, filters = {}) {
  const contract = response.coverageContract || {};
  const confidence = response.dataConfidence || {};
  const classification = classifyAskNacProvenance(response);
  const branch = filters.branch || response.branch || confidence.branch || null;
  const windowStart = contract.availableStart || contract.requestedStart || response.periodStart || null;
  const windowEnd = contract.availableEnd || contract.requestedEnd || response.periodEnd || null;
  const dateWindow = contract.spokenLabel
    || response.periodLabel
    || (windowStart && windowEnd ? `${windowStart} to ${windowEnd}` : windowStart || windowEnd || null);
  const freshness = contract.latestAvailableDate
    || confidence.freshThrough
    || confidence.freshness
    || response.freshness
    || null;

  return {
    classification,
    branch: branch || "Unavailable",
    dateWindow: dateWindow || "Unavailable",
    freshness: freshness || "Unavailable",
  };
}

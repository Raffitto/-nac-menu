import { ANSWER_TYPES } from "../../intelligence/askNac/askNacContract";

/** User-facing trust label for mobile answer cards (UI only). */
export function getMobileTrustSummary(response) {
  if (!response || response.answerType === ANSWER_TYPES.ERROR || response.answerType === ANSWER_TYPES.UNKNOWN) {
    return { label: "Data Unavailable", tone: "error" };
  }

  const coverage = String(response.coverageContract?.coverageStatus || response.dataConfidence?.coverageStatus || "").toUpperCase();
  if (coverage === "NO_DATA") return { label: "Data Unavailable", tone: "error" };
  if (coverage === "SOURCE_DELAYED") return { label: "Source delayed", tone: "partial" };
  if (["PARTIAL", "CURRENT_DAY_NOT_COMPLETE"].includes(coverage)) return { label: "Partial Data", tone: "partial" };

  if (response.answerType === ANSWER_TYPES.DOCUMENT_NO_MATCH) {
    return { label: "No matching records", tone: "partial" };
  }

  if (response.answerType === ANSWER_TYPES.MISSING_DATA || response.localFallback) {
    return { label: "Partial Data", tone: "partial" };
  }

  if (response.isAiGenerated) return { label: "AI Explained", tone: "ai" };
  return { label: "Verified Data", tone: "verified" };
}

/** Technical metadata shown inside collapsed Details (audit trail preserved). */
export function getTechnicalTrustDetails(response) {
  if (!response) return [];

  const rows = [];

  if (response.conversationResolution?.usedContext && response.conversationResolution?.resolvedQuestion) {
    rows.push({
      label: "Resolved as",
      value: `"${response.conversationResolution.resolvedQuestion}"`,
    });
  }

  if (response.isAiGenerated) {
    rows.push({ label: "Narration", value: "AI explained (server)" });
  } else if (response.serverConnected && !response.localFallback) {
    rows.push({ label: "Computation", value: "Verified deterministic" });
  } else {
    rows.push({ label: "Computation", value: "Verified data" });
  }

  if (response.localFallback) {
    rows.push({ label: "Fallback", value: "Local fallback" });
  }

  if (response.serverConnected != null) {
    rows.push({
      label: "Server",
      value: response.serverConnected ? "Server connected" : "Server unavailable",
    });
  }

  if (response.aiConnected != null) {
    rows.push({
      label: "AI pipeline",
      value: response.aiConnected ? "AI connected" : "AI unavailable",
    });
  }

  if (response.confidence) {
    rows.push({ label: "Confidence", value: `${response.confidence} confidence` });
  }

  if (response.intent) {
    rows.push({ label: "Intent", value: response.intent });
  }

  if (response.cashUpDebug?.selectedTool) {
    rows.push({ label: "Cash-up tool", value: response.cashUpDebug.selectedTool });
  }

  if (response.cashUpDebug?.failureReason) {
    rows.push({ label: "Cash-up failure", value: response.cashUpDebug.failureReason });
  }

  return rows;
}

/** Header badge for mobile Ask NAC top bar. */
export function getMobileConnectionBadge({
  lastResponse = null,
  lastError = false,
  session = null,
  serverConfigured = false,
}) {
  if (lastError) return { label: "Last query failed", shortLabel: "Last query failed", tone: "local" };
  if (lastResponse) {
    const summary = getMobileTrustSummary(lastResponse);
    return {
      label: `Last answer: ${summary.label}`,
      shortLabel: `Last: ${summary.label}`,
      tone: summary.tone === "verified" ? "connected" : summary.tone === "ai" ? "ai" : summary.tone === "partial" ? "local" : "local",
    };
  }

  if (serverConfigured && session?.access_token) {
    return { label: "AI configured; connection not verified", shortLabel: "AI configured", tone: "local" };
  }

  if (serverConfigured) return { label: "Server not verified", shortLabel: "Not verified", tone: "local" };
  return { label: "Server not configured", shortLabel: "Not configured", tone: "local" };
}

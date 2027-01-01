import { ANSWER_TYPES } from "../../intelligence/askNac/askNacContract";
import {
  getMobileConnectionBadge,
  getMobileTrustSummary,
  getTechnicalTrustDetails,
} from "./askNacTrustLabels";

describe("askNacTrustLabels", () => {
  test("maps verified deterministic to Verified Data", () => {
    expect(
      getMobileTrustSummary({
        answerType: ANSWER_TYPES.METRIC,
        serverConnected: true,
        localFallback: false,
        isAiGenerated: false,
      }).label,
    ).toBe("Verified Data");
  });

  test("maps AI narrated to AI Explained", () => {
    expect(
      getMobileTrustSummary({
        answerType: ANSWER_TYPES.METRIC,
        isAiGenerated: true,
      }).label,
    ).toBe("AI Explained");
  });

  test("maps local fallback to Partial Data", () => {
    expect(
      getMobileTrustSummary({
        answerType: ANSWER_TYPES.METRIC,
        localFallback: true,
      }).label,
    ).toBe("Partial Data");
  });

  test("maps error to Data Unavailable", () => {
    expect(getMobileTrustSummary({ answerType: ANSWER_TYPES.ERROR }).label).toBe("Data Unavailable");
  });

  test("keeps technical labels in details", () => {
    const rows = getTechnicalTrustDetails({
      serverConnected: true,
      localFallback: true,
      confidence: "high",
    });
    expect(rows.some((row) => row.value === "Local fallback")).toBe(true);
    expect(rows.some((row) => row.value === "high confidence")).toBe(true);
  });

  test("shows resolved question in technical details", () => {
    const rows = getTechnicalTrustDetails({
      conversationResolution: {
        usedContext: true,
        resolvedQuestion: "Who drove the most Google redirects last month?",
      },
      serverConnected: true,
      confidence: "high",
    });
    expect(rows.some((row) => row.label === "Resolved as")).toBe(true);
  });
  test("explicit no-data, delayed and partial coverage precede narration", () => {
    expect(getMobileTrustSummary({ answerType: ANSWER_TYPES.METRIC, coverageContract: { coverageStatus: "NO_DATA" } }).label).toBe("Data Unavailable");
    expect(getMobileTrustSummary({ answerType: ANSWER_TYPES.METRIC, coverageContract: { coverageStatus: "SOURCE_DELAYED" } }).label).toBe("Source delayed");
    expect(getMobileTrustSummary({ answerType: ANSWER_TYPES.METRIC, isAiGenerated: true, coverageContract: { coverageStatus: "PARTIAL" } }).label).toBe("Partial Data");
  });
  test("does not imply a live connection or current freshness from configuration or past answers", () => {
    expect(getMobileConnectionBadge({ session: { access_token: "test" }, serverConfigured: true }).label).toBe("AI configured; connection not verified");
    expect(getMobileConnectionBadge({}).label).toBe("Server not configured");
    expect(getMobileConnectionBadge({ lastResponse: { answerType: ANSWER_TYPES.METRIC, serverConnected: true } }).label).toBe("Last answer: Verified Data");
    expect(getMobileConnectionBadge({ lastError: true }).label).toBe("Last query failed");
  });

});

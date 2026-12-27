import { buildAskNacProvenance, classifyAskNacProvenance } from "./askNacProvenance";

describe("Ask NAC provenance", () => {
  test("classifies complete verified answers as Actual", () => {
    expect(classifyAskNacProvenance({
      coverageContract: { coverageStatus: "COMPLETE" },
      keyMetrics: [{ label: "Net sales", value: 100 }],
    })).toBe("Actual");
  });

  test("classifies missing, stale, theoretical, and estimated from source metadata only", () => {
    expect(classifyAskNacProvenance({
      answerType: "missing_data",
      coverageContract: { coverageStatus: "NO_DATA" },
    })).toBe("Missing");
    expect(classifyAskNacProvenance({
      coverageContract: { coverageStatus: "SOURCE_DELAYED" },
      keyMetrics: [{ label: "Net sales", value: 100 }],
    })).toBe("Stale");
    expect(classifyAskNacProvenance({
      dataConfidence: { classification: "theoretical" },
      keyMetrics: [{ label: "Food cost", value: 28 }],
    })).toBe("Theoretical");
    expect(classifyAskNacProvenance({
      dataConfidence: { basis: "estimated" },
      keyMetrics: [{ label: "Covers", value: 40 }],
    })).toBe("Estimated");
  });

  test("surfaces branch, date window, and freshness without inventing values", () => {
    expect(buildAskNacProvenance({
      coverageContract: {
        coverageStatus: "COMPLETE",
        spokenLabel: "20–26 Dec 2026",
        latestAvailableDate: "2026-12-26",
      },
    }, { branch: "khobar" })).toEqual({
      classification: "Actual",
      branch: "khobar",
      dateWindow: "20–26 Dec 2026",
      freshness: "2026-12-26",
    });

    expect(buildAskNacProvenance({
      answerType: "missing_data",
      coverageContract: { coverageStatus: "NO_DATA" },
    })).toEqual({
      classification: "Missing",
      branch: "Unavailable",
      dateWindow: "Unavailable",
      freshness: "Unavailable",
    });
  });
});

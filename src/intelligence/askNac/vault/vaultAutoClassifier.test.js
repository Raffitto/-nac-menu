import { classifyVaultUpload, mergeAutoClassification } from "./vaultAutoClassifier";

describe("vaultAutoClassifier", () => {
  test("detects daily logbook from filename", () => {
    const result = classifyVaultUpload({
      filename: "Khobar daily logbook June 2026.xlsx",
      metadata: {},
    });
    expect(result.detectedReportType).toBe("daily_logbook");
    expect(result.detectedBranch).toBe("khobar");
    expect(result.classificationConfidence).toBeGreaterThan(0.5);
    expect(result.allowManualOverride).toBe(true);
  });

  test("detects NAC Khobar logbook day-month filename", () => {
    const result = classifyVaultUpload({
      filename: "14_June_NAC_Khobar_Logbook.docx.pdf",
      referenceDate: new Date("2027-01-01T12:00:00Z"),
      metadata: {},
    });
    expect(result.detectedReportType).toBe("daily_logbook");
    expect(result.detectedBranch).toBe("khobar");
    expect(result.detectedPeriod.periodStart).toBe("2026-06-14");
    expect(result.detectedPeriod.periodEnd).toBe("2026-06-14");
  });

  test("detects foodics export and sales department", () => {
    const result = classifyVaultUpload({
      filename: "Riyadh foodics waiter sales May.xlsx",
      metadata: {},
    });
    expect(result.detectedReportType).toBe("foodics_export");
    expect(result.detectedBranch).toBe("riyadh");
    expect(result.detectedDepartment).toBe("sales");
  });

  test("respects manual override when provided", () => {
    const merged = mergeAutoClassification(
      {
        reportType: "cash_up",
        branch: "jeddah",
        useAutoClassification: true,
      },
      classifyVaultUpload({ filename: "random.txt", metadata: {} }),
    );
    expect(merged.reportType).toBe("cash_up");
    expect(merged.branch).toBe("jeddah");
  });

  test("classifies temperature log with food safety taxonomy", () => {
    const result = classifyVaultUpload({ filename: "Khobar temperature log June.xlsx" });
    expect(result.detectedReportType).toBe("food_safety_temperature");
    expect(result.detectedKnowledgeSubdomain).toBe("food_safety.temperature");
    expect(result.detectedDataLayer).toBe("brand_brain");
  });

  test("classifies supplier evaluation as procurement", () => {
    const result = classifyVaultUpload({ filename: "Supplier evaluation vendor A.xlsx" });
    expect(result.detectedReportType).toBe("supplier_evaluation");
    expect(result.detectedKnowledgeDomain).toBe("procurement");
    expect(result.detectedKnowledgeSubdomain).toBe("procurement.supplier");
  });

  test("classifies reheating log as food_safety.temperature", () => {
    const result = classifyVaultUpload({ filename: "Reheating log hot holding.pdf" });
    expect(result.detectedReportType).toBe("food_safety_temperature");
    expect(result.detectedKnowledgeSubdomain).toBe("food_safety.temperature");
    expect(result.detectedKnowledgeDomain).toBe("food_safety");
  });
});


test("historical logbook dates honor explicit years and never infer future records at New Year", () => {
  const referenceDate = new Date("2027-01-01T12:00:00Z");
  const explicit = classifyVaultUpload({filename:"NAC_Khobar_Daily_Logbook_14_June_2025.xlsx", referenceDate});
  expect(explicit.detectedPeriod.periodStart).toBe("2025-06-14");
  expect(classifyVaultUpload({filename:"Khobar daily logbook June 2026.xlsx", referenceDate}).detectedPeriod).toMatchObject({periodStart:"2026-06-01", periodEnd:"2026-06-30"});
  expect(classifyVaultUpload({filename:"NAC_Khobar_logbook_31_December.xlsx", referenceDate}).detectedPeriod.periodStart).toBe("2026-12-31");
  expect(classifyVaultUpload({filename:"NAC Hettin logbook 2027-01-01.xlsx", referenceDate}).detectedBranch).toBe("hettin");
  expect(classifyVaultUpload({filename:"NAC Riyadh logbook 2027-01-01.xlsx", referenceDate}).detectedBranch).toBe("riyadh");
  expect(classifyVaultUpload({filename:"NAC Khobar logbook 2027-02-31.xlsx", referenceDate}).detectedPeriod.periodStart).toBeNull();
  expect(classifyVaultUpload({filename:"forecast June.xlsx", referenceDate}).detectedPeriod.periodStart).toBe("2027-06-01");
});

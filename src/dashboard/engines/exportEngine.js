import * as XLSX from "../../platform/spreadsheet/legacyWorkbook";
import {
  exportReviewSummaryPdf,
  buildExecutiveBrief,
} from "./reviewSummaryPdfExport";
import { executiveUnifiedExportSheets } from "./executiveUnifiedExportEngine";
import { exportCSV } from "../utils/formatters";
import { exportCell, formatExecutiveConversion, filterExecutiveRows } from "../utils/intelligenceSanity";
import { buildExportCommentary } from "../utils/itemBehaviorEngine";
import { businessDayExportNote } from "../utils/businessDay";
import { branchDisplayName } from "../utils/rangeState";
import { branchExportName } from "../config/branchDisplayConfig";
import { REVIEW_METRIC } from "../config/reviewMetricLabels";
import { visitsFromSummary } from "../utils/reviewVisitMetrics";
import { exportVisibilityPDF } from "./visibilityPdfExport";

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatConvExport(f) {
  return formatExecutiveConversion(f);
}

/** Premium multi-sheet XLSX — boardroom structure */
export async function exportExecutiveXLSX({
  briefing,
  intelligence,
  menuEngineering,
  forecasts,
  kpis,
  categoryGrades,
  searchIntel,
  cannibalization,
  exportMeta,
}) {
  const wb = XLSX.utils.book_new();
  const generated = new Date().toLocaleString();
  const funnels = filterExecutiveRows(intelligence?.funnels || []);
  const bizNote = intelligence?.businessDay?.note || businessDayExportNote();
  const reportTitle = exportMeta?.title || "NAC Menu OS — Operational Intelligence";

  const summaryRows = [
    [reportTitle],
    ["Generated", generated],
    ["Period", exportMeta?.period || bizNote],
    ["Business day", bizNote],
    [],
    ["Management Brief"],
    ["What is working", exportCell((briefing?.strongest || []).join("; "))],
    ["Needs attention", exportCell((briefing?.weakest || []).join("; "))],
    ["Do today", exportCell((briefing?.todayActions || []).join("; "))],
    ["Monitor next", exportCell(briefing?.monitor?.join?.("; ") || briefing?.focus)],
    [],
    ["KPIs", "Value"],
    ["Sessions", exportCell(kpis?.sessions)],
    ["Impressions", exportCell(kpis?.impressions)],
    ["Deep interest (opens)", exportCell(kpis?.modal_opens)],
    ["QR Scans", exportCell(kpis?.qr)],
    ["Bounce %", kpis?.bounce_pct != null ? `${kpis.bounce_pct}%` : "—"],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Summary");

  const commentaryRows = [["AI Commentary", ""]];
  (forecasts?.narratives || []).slice(0, 3).forEach((n) => {
    commentaryRows.push([exportCell(n.message)]);
  });
  funnels.slice(0, 5).forEach((f) => {
    const note = buildExportCommentary(f);
    if (note) commentaryRows.push([f.item_name, note]);
  });
  if (commentaryRows.length === 1) {
    commentaryRows.push(["Visibility and sales patterns will sharpen as more guest sessions are collected."]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(commentaryRows), "AI Commentary");

  if (funnels.length) {
    const visibilitySheet = funnels.map((f) => ({
      Item: exportCell(f.item_name),
      Impressions: exportCell(f.impressions ?? f.item_impressions),
      "Deep Interest": exportCell(f.item_modal_opens ?? f.item_opens),
      "Open Rate %": f.modal_open_rate != null ? `${f.modal_open_rate}%` : "—",
      Orders: exportCell(f.orders),
      "Impression Conv %": formatConvExport(f),
      "Visual Efficiency": f.visual_efficiency_score ?? "—",
      "Behavior Type": exportCell(f.behavior_type),
      Confidence: exportCell(f.signal_strength || f.confidence_combined),
      "Attention Score": exportCell(f.attention_score),
      "Revenue/Impression": exportCell(f.revenue_per_view),
      Note: buildExportCommentary(f),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(visibilitySheet), "Visibility vs Sales");
  } else {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([["No visibility data", "Collect guest impressions or import Foodics sales."]]),
      "Visibility vs Sales",
    );
  }

  if (categoryGrades?.length || intelligence?.categoryGrades?.length) {
    const grades = categoryGrades || intelligence.categoryGrades;
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        grades.map((g) => ({
          Category: g.name,
          Grade: g.grade,
          Score: g.score,
          Reason: g.reason,
          "Strongest item": g.strongest_item,
          "Weakest item": g.weakest_item,
          Action: g.action,
          Confidence: g.confidence,
        })),
      ),
      "Category Grades",
    );
  }

  const search = searchIntel || intelligence?.search?.advanced;
  if (search) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        { Metric: "Search friction score", Value: search.searchFrictionScore },
        { Metric: "Unmet demand score", Value: search.unmetDemandScore },
        ...search.topFailed.slice(0, 8).map((s) => ({ Type: "Failed", Query: s.query, Count: s.count })),
        ...search.topSuccessful.slice(0, 5).map((s) => ({ Type: "Success", Query: s.query, Count: s.count })),
      ]),
      "Search Intelligence",
    );
  }

  if (forecasts?.narratives?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["Forecast signals"],
        ...forecasts.narratives.map((n) => [n.message, n.confidence || ""]),
      ]),
      "Forecast",
    );
  }

  const cann = cannibalization || intelligence?.cannibalization;
  if (cann?.groups?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        cann.groups.map((g) => ({
          Group: g.competing_group,
          Dominant: g.dominant_item,
          Weaker: g.weaker_item,
          Recommendation: g.recommendation,
          Confidence: g.confidence,
        })),
      ),
      "Cannibalization",
    );
  }

  if (menuEngineering?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        menuEngineering.map((m) => ({
          Item: exportCell(m.item_name),
          Quadrant: exportCell(m.quadrant),
          Impressions: exportCell(m.views),
          Orders: exportCell(m.orders),
          Suggestion: exportCell(m.suggestion),
        })),
      ),
      "Menu Engineering",
    );
  }

  if (funnels.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        funnels.map((f) => ({
          Item: f.item_name,
          Impressions: f.impressions ?? f.item_impressions,
          Opens: f.item_modal_opens ?? f.item_opens,
          Orders: f.orders,
          "Behavior Type": f.behavior_type,
          "Attention Score": f.attention_score,
          Note: buildExportCommentary(f),
        })),
      ),
      "Raw Data",
    );
  }

  const buf = await XLSX.write(wb);
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    "nac-visibility-intelligence.xlsx",
  );
}

export function exportExecutivePDF(opts) {
  exportVisibilityPDF(opts);
}

export function exportIntelligenceCSV(intelligence) {
  const headers = [
    "Item",
    "Impressions",
    "Deep interest",
    "Open rate",
    "Orders",
    "Impression conversion",
    "Visual efficiency",
    "Behavior type",
    "Confidence",
    "AI note",
  ];
  const rows = filterExecutiveRows(intelligence?.funnels || []).map((f) => [
    f.item_name,
    f.impressions ?? f.item_impressions ?? "",
    f.item_modal_opens ?? f.item_opens ?? "",
    f.modal_open_rate != null ? `${f.modal_open_rate}%` : "",
    f.orders,
    formatConvExport(f),
    f.visual_efficiency_score ?? "",
    f.behavior_type ?? "",
    f.signal_strength ?? "",
    buildExportCommentary(f),
  ]);
  if (!rows.length) {
    exportCSV("nac-visibility-export.csv", ["Note"], [["Visibility data not available yet."]]);
    return;
  }
  exportCSV("nac-visibility-export.csv", headers, rows);
}

function fallbackRow(msg = "Not enough data for this section yet.") {
  return [[msg]];
}

/** Context-aware Review Intelligence export (branch + range from current view) */
export async function exportReviewIntelligenceReport({
  branch,
  selectedRange,
  rangeLabel,
  review,
  unified,
  comparison: comparisonIn,
  branchComparison,
  staffStats = [],
  employees = [],
  diagnostics,
  predictivePackage = null,
  commandPackage = null,
  format = "xlsx",
  canDownload = () => true,
}) {
  if (!canDownload()) return;
  const comparison = (comparisonIn ?? branchComparison ?? []).map((row) => ({
    ...row,
    conversion_pct: visitsFromSummary(row).conversion_pct,
  }));
  const normalizedStaff = staffStats.map((s) => ({
    ...s,
    conversion_pct: visitsFromSummary(s).conversion_pct,
  }));
  const summaryConversion = visitsFromSummary(review).conversion_pct;
  const staffRows = normalizedStaff.map((s) => ({
    Staff: s.name,
    Role: s.role,
    Branch: s.branch ? branchExportName(s.branch) : branch,
    [REVIEW_METRIC.cardTaps]: s.scans ?? s.opens,
    [REVIEW_METRIC.reviewInteractions]: s.generated,
    "Copy events": s.copy,
    [REVIEW_METRIC.googleRedirects]: s.google,
    [REVIEW_METRIC.toGooglePct]: s.conversion_pct ?? "N/A",
    "Raw QR scan events": s.raw_qr_scans,
    "Raw Google redirect events": s.raw_google_redirects,
    "Unmatched redirect events": s.unmatched_redirects,
    "Unidentifiable scan events": s.unidentifiable_scans,
  }));
  const classificationRows = employees.map((e) => ({
    Employee: e.name,
    Classification: e.classification?.label,
    "Coaching note": e.classification?.reason,
    [REVIEW_METRIC.cardTaps]: e.metrics?.scans_generated,
    [REVIEW_METRIC.reviewInteractions]: e.metrics?.reviews_generated,
    [REVIEW_METRIC.googleRedirects]: e.metrics?.google_clicks,
    [REVIEW_METRIC.toGooglePct]: e.metrics?.review_conversion_pct ?? "N/A",
    Confidence: e.metrics?.confidence,
  }));

  if (format === "pdf") {
    exportReviewSummaryPdf({
      branch,
      selectedRange,
      rangeLabel,
      review: { ...review, conversion_pct: summaryConversion },
      unified,
      staffStats: normalizedStaff,
      employees,
      comparison,
      branchComparison: comparison,
      predictivePackage,
      commandPackage,
    });
    return;
  }

  if (format === "csv") {
    const headers = staffRows.length
      ? Object.keys(staffRows[0])
      : ["Staff", REVIEW_METRIC.toGooglePct];
    const rows = staffRows.length
      ? staffRows.map((row) => headers.map((header) => row[header]))
      : [["Not enough data for this section yet.", ""]];
    exportCSV(
      `nac-review-intelligence-${String(branch || "network").replace(/\s+/g, "-").toLowerCase()}-${selectedRange}.csv`,
      headers,
      rows,
    );
    return;
  }

  const title = `NAC HOSPITALITY OS · Review Intelligence — ${branch} — ${rangeLabel}`;
  const generated = new Date().toLocaleString();
  const showComparison = comparison.length > 0;
  const branchKey = (branch || "").toLowerCase().replace(/\s+/g, "");
  const branchRow = comparison.find(
    (b) => branchDisplayName(b.branch_id).toLowerCase() === branchKey || b.branch_id === branchKey,
  );

  const wb = XLSX.utils.book_new();
  const summary = [
    [title],
    ["Generated", generated],
    ["Branch", branch],
    ["Period", rangeLabel],
    [],
    ["Metric", "Value"],
    [REVIEW_METRIC.cardTaps, review?.qr_scans ?? 0],
    [REVIEW_METRIC.reviewInteractions, review?.reviews_generated ?? 0],
    [REVIEW_METRIC.googleRedirects, review?.google_clicks ?? 0],
    [REVIEW_METRIC.tapToGooglePct, summaryConversion ?? "N/A"],
    ["Raw QR scan events", review?.raw_qr_scans ?? "N/A"],
    ["Raw Google redirect events", review?.raw_google_redirects ?? "N/A"],
    ["Unmatched redirect events", review?.unmatched_redirects ?? "N/A"],
    ["Scans without reliable tracking", review?.unidentifiable_scans ?? "N/A"],
    ["Menu sessions", unified?.sessions ?? 0],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Summary");

  if (staffRows.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(staffRows), "Staff");
  } else {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fallbackRow()), "Staff");
  }

  if (classificationRows.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(classificationRows),
      "Classifications",
    );
  }

  if (showComparison) {
    const rows = comparison.map((b) => ({
      Branch: branchExportName(b.branch_id),
      [REVIEW_METRIC.cardTaps]: b.qr_scans,
      [REVIEW_METRIC.reviewInteractions]: b.reviews_generated,
      [REVIEW_METRIC.googleRedirects]: b.google_redirects,
      [REVIEW_METRIC.tapToGooglePct]: b.conversion_pct ?? "N/A",
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Branch benchmark");
  }

  if (branchRow) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        [`${branch} focus`],
        [REVIEW_METRIC.cardTaps, branchRow.qr_scans],
        [REVIEW_METRIC.reviewInteractions, branchRow.reviews_generated],
        [REVIEW_METRIC.googleRedirects, branchRow.google_redirects],
        [REVIEW_METRIC.tapToGooglePct, branchRow.conversion_pct],
      ]),
      "Branch focus",
    );
  }

  const brief = buildExecutiveBrief(review, staffStats, comparison, branch);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Executive brief"],
      ["Top opportunity", brief.topOpportunity],
      ["Strongest branch", brief.strongestBranch],
      ["Weakest funnel", brief.weakestFunnel],
      ["Est. missed Google redirects", brief.missedGoogle],
      ["Recommendation", brief.recommendation],
    ]),
    "Executive brief",
  );

  if (diagnostics?.issues?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        diagnostics.issues.map((i) => ({
          Code: i.code,
          Message: i.message,
          Severity: i.severity,
        }))
      ),
      "Data quality"
    );
  } else {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fallbackRow()), "Data quality");
  }

  const safeBranch = branch.replace(/\s+/g, "-").toLowerCase();
  return XLSX.writeFile(wb, `nac-review-intelligence-${safeBranch}-${selectedRange}.xlsx`, canDownload);
}

/** @deprecated use exportReviewIntelligenceReport */
export function exportUnifiedIntelligenceXLSX(ctx) {
  exportReviewIntelligenceReport({ ...ctx, format: "xlsx" });
}

/** Unified executive report — multi-sheet XLSX (reuses PDF data package). */
export async function exportExecutiveUnifiedXLSX(pkg) {
  if (!pkg) return;
  const sheets = executiveUnifiedExportSheets(pkg);
  const wb = XLSX.utils.book_new();

  const metaRows = [
    ["NAC Executive Report"],
    ["Period", pkg.meta?.periodLabel || ""],
    ["Branch", pkg.meta?.branchLabel || ""],
    ["Generated", new Date().toLocaleString("en-GB", { timeZone: "Asia/Riyadh" })],
    ["Data source", pkg.meta?.dataSourceNote || ""],
    [],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(metaRows), "Summary");

  sheets.forEach((sheet) => {
    const rows = sheet.note
      ? [[sheet.note], [], sheet.headers, ...sheet.rows]
      : [sheet.headers, ...sheet.rows];
    const safeName = sheet.name.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), safeName);
  });

  const buf = await XLSX.write(wb);
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${pkg.meta?.filenameBase || "NAC-Executive-Report"}.xlsx`,
  );
}

export {
  exportVisualIntelligencePDF,
  exportExecutiveVisualPDF,
} from "./executiveVisualPdfExport";

export {
  exportVisualIntelligenceXLSX,
  exportExecutiveVisualXLSX,
} from "./executiveVisualXlsxExport";

export { exportDetailedBranchOperationalReview } from "./detailedBranchReviewExport";
export {
  buildAllBranchOperationalReports,
  buildBranchOperationalReport,
} from "./branchOperationalReviewEngine";

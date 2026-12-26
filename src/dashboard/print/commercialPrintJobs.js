/**
 * Commercial Print Center job builders & catalog (Phase 1 — Priority 2).
 *
 * Strictly reuses existing structured print engines (recipePrintJob, drinkPrintJob,
 * sopPrintJob, PrintPreview, ExportCenter, executiveUnifiedPdfExport) and
 * Strictly excludes fictional rehearsal print packs from production commercial views.
 */

import { SOP_TEMPLATES } from "../../restaurant/unification/operationalSop";
import { branchDashboardName } from "../config/branchDisplayConfig";
import {
  UNAVAILABLE_LABEL,
  formatCountMetric,
  formatPercentMetric,
  formatSarMetric,
} from "../services/liveCommercialDataService";

export const PRINT_CENTER_CATEGORIES = [
  {
    id: "recipes",
    label: "Recipes & Food Bible",
    subtitle: "Canonical kitchen & bar recipe specs, yields, ingredients, and prep methods",
  },
  {
    id: "checklists",
    label: "Checklists & SOPs",
    subtitle: "Printable opening, closing, hygiene, and FOH uniform operational checklists",
  },
  {
    id: "reports",
    label: "Operational Reports",
    subtitle: "Staff performance PDFs, review summaries, and structured CSV exports",
  },
  {
    id: "management",
    label: "Management Documents",
    subtitle: "Executive Commercial Brief and Unified Executive PDF report",
  },
];

export function getCommercialSopTemplates() {
  return SOP_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    kind: tpl.kind,
    title: tpl.title,
    version: tpl.version,
    sourceFilename: tpl.source?.filename || UNAVAILABLE_LABEL,
    groupCount: Array.isArray(tpl.groups) ? tpl.groups.length : 0,
  }));
}

/**
 * Builds a structured PrintPreview job for the Management Executive Brief
 * using live connected production KPIs (strictly Unavailable for missing data).
 */
export function executiveBriefPrintJob(snapshot, branchId = "khobar") {
  const branchLabel = branchDashboardName(branchId);
  const orders = snapshot?.orders || {};
  const recon = snapshot?.reconciliation || {};
  const rollup = snapshot?.menuRollup || {};
  const menuTop = snapshot?.menuEngineering?.topItems || [];
  const staffTop = snapshot?.creatorSales?.leaders || [];
  const availability = snapshot?.availabilityMatrix || [];

  const windowRange =
    orders.earliestDate && orders.latestDate
      ? orders.earliestDate + " to " + orders.latestDate
      : UNAVAILABLE_LABEL;

  const sections = [
    {
      id: "executive-kpis",
      title: "Executive Commercial Summary",
      notice: "Read-only connected production data · Missing financial feeds render as Unavailable, never 0.",
      columns: ["Metric", "Value", "Freshness / Coverage"],
      rows: [
        ["Net Sales (ex-VAT)", formatSarMetric(orders.netSales), orders.latestDate || UNAVAILABLE_LABEL],
        ["Covers", formatCountMetric(orders.covers), orders.orderCount ? formatCountMetric(orders.orderCount) + " checks" : UNAVAILABLE_LABEL],
        ["Average Check", formatSarMetric(orders.avgCheck, { decimals: 1 }), "Per cover"],
        [
          "Cash-Up vs. Foodics Variance",
          recon.avgAbsVariancePct != null ? formatPercentMetric(recon.avgAbsVariancePct, { decimals: 2 }) : UNAVAILABLE_LABEL,
          recon.latestDate ? "Reconciled through " + recon.latestDate + " (" + recon.daysCount + "d)" : UNAVAILABLE_LABEL,
        ],
        [
          "Guest Menu QR Scans",
          formatCountMetric(rollup.qrScans),
          rollup.itemOpens != null ? formatCountMetric(rollup.itemOpens) + " item opens (Rollup RPC)" : UNAVAILABLE_LABEL,
        ],
        ["Google Places Live Rating", UNAVAILABLE_LABEL, "Server key GOOGLE_PLACES_API_KEY pending"],
        ["Actual COGS / Payroll / Net Profit", UNAVAILABLE_LABEL, "Pending verified finance feed & Astra chart of accounts"],
      ],
    },
    {
      id: "top-menu-items",
      title: "Top Menu Engineering Performers",
      notice: "Source: foodics_normalized_observations (menu_engineering)",
      columns: ["Menu Item", "Class", "Qty Sold", "Net Sales"],
      rows: menuTop.length
        ? menuTop.slice(0, 8).map((item) => [
            item.label,
            item.classification || UNAVAILABLE_LABEL,
            formatCountMetric(item.quantity),
            formatSarMetric(item.sales),
          ])
        : [[UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL]],
    },
    {
      id: "top-creators",
      title: "Top Floor Sales Creators",
      notice: "Source: foodics_normalized_observations (sales_by_creator)",
      columns: ["Staff Creator", "Orders", "Guests", "Net Sales"],
      rows: staffTop.length
        ? staffTop.slice(0, 8).map((c) => [
            c.label,
            formatCountMetric(c.orders),
            formatCountMetric(c.guests),
            formatSarMetric(c.netSales),
          ])
        : [[UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL]],
    },
    {
      id: "data-availability",
      title: "Data Availability & Source Governance",
      columns: ["Domain", "Status", "Fresh Through", "Source"],
      rows: availability.length
        ? availability.map((row) => [row.domain, row.status, row.freshThrough, row.source])
        : [[UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL, UNAVAILABLE_LABEL]],
    },
  ];

  return {
    title: branchLabel + " · Executive Commercial Brief",
    context: "Window: " + windowRange + " · Generated " + new Date().toISOString().slice(0, 10),
    notice: "Commercial Management Document · Connected Production Sources Only (Rehearsal packs excluded)",
    sections,
  };
}

// Read-only presentation tour and release-readiness metadata.
// Strictly loopback ?demo-evidence=1 + fail-closed RBAC; zero live writes.
import { isRestaurantLoopback } from "../demoMode";
import { canProfileReadBranch } from "../../lib/rbacIntelligenceScope";

const BRANCH = "khobar";

export const PRESENTATION_STOPS = Object.freeze([
  Object.freeze({
    id: "floor-service",
    number: 1,
    title: "Floor & Service Operations",
    shortTitle: "Floor & Service",
    view: null,
    externalHref: "/?view=restaurant&demo=1",
    externalLabel: "Open Staff Floor Demo",
    readiness: "release-ready",
    readinessLabel: "Staging Verified",
    metric: "5 Stations",
    metricLabel: "Reception · Waiter · Cashier · Kitchen · Bar",
    cue: "Walk leadership through one live multi-device table lifecycle from seating to kitchen/bar fire and bill settlement.",
  }),
  Object.freeze({
    id: "menu",
    number: 2,
    title: "Menu Manager & Printed QR Menu",
    shortTitle: "Menu & QR",
    view: "menu",
    readiness: "release-ready",
    readinessLabel: "Live-Protected",
    metric: "Live QR",
    metricLabel: "Guest menu isolated from rehearsal",
    cue: "Show menu structure, pricing, and allergen controls while emphasizing the live public QR menu stays untouched.",
  }),
  Object.freeze({
    id: "inventory",
    number: 3,
    title: "Inventory & Stock Control",
    shortTitle: "Inventory",
    view: "inventory",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "0 Live Writes",
    metricLabel: "Projected balance · count · variance",
    cue: "Demonstrate theoretical order deductions, simulated closing counts, and instant SAR/unit variance without touching real stock.",
  }),
  Object.freeze({
    id: "reports",
    number: 4,
    title: "Weekly Departmental Reports",
    shortTitle: "Weekly Reports",
    view: "reports",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "Sun–Sat",
    metricLabel: "Waste · Transfers · Staff Meals · XLSX / PDF",
    cue: "Record sample BOH/BAR entries, review departmental totals, and preview one-click Excel export and clean PDF print.",
  }),
  Object.freeze({
    id: "reviews",
    number: 5,
    title: "Guest Reviews & QR Redirects",
    shortTitle: "Reviews",
    view: "reviews",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "QR Tracked",
    metricLabel: "Redirect events · honest attribution",
    cue: "Show how QR review redirects are counted transparently without claiming unverified posted Google review totals.",
  }),
  Object.freeze({
    id: "food-bible",
    number: 6,
    title: "Food Bible & Drink Bible",
    shortTitle: "Food & Drink Bible",
    view: "food-bible",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "62 Drinks · Food",
    metricLabel: "Source-review flags · printable sheets",
    cue: "Highlight kitchen and bar standards, red needs-review flags for unresolved recipes, and structured section printing.",
  }),
  Object.freeze({
    id: "training-sop",
    number: 7,
    title: "Training & Operational SOPs",
    shortTitle: "Training & SOPs",
    view: "overview",
    anchorSelector: ".nac-training-review",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "8 Modules · 3 SOPs",
    metricLabel: "9 PDFs · Opening & closing rehearsals",
    cue: "Step through staff training source checklists and fictional opening/closing SOP walkthroughs with blank checklist printing.",
  }),
  Object.freeze({
    id: "intelligence",
    number: 8,
    title: "Ask NAC Guided Intelligence",
    shortTitle: "Ask NAC",
    view: "intelligence",
    readiness: "demo-rehearsal",
    readinessLabel: "Demo Rehearsal",
    metric: "1 Shared Run",
    metricLabel: "Citation-backed management answers",
    cue: "Ask prepared management questions answered from the exact same live rehearsal run, with source references and caveats.",
  }),
]);

export const READINESS_TIERS = Object.freeze([
  Object.freeze({
    id: "release-ready",
    badge: "Live-Protected",
    title: "Release-Ready / Existing Live-Protected",
    summary: "Core surfaces already hardened with role/branch gating and live-site protection.",
    items: Object.freeze([
      "Public Guest QR Menu — live production surface isolated and unchanged",
      "Staff Authentication & Fail-Closed RBAC — strict role and branch scoping",
      "Floor, POS, Kitchen & Bar Multi-Device Flows — verified on staging",
    ]),
  }),
  Object.freeze({
    id: "demo-rehearsal",
    badge: "Demo Only",
    title: "Isolated Demo / Rehearsal Mode",
    summary: "Memory-only presentation workflows running locally with zero database or Foodics mutations.",
    items: Object.freeze([
      "Synthetic Order, Discount, Waste, Transfer & Staff-Meal Ledger",
      "Simulated Stock Count & Variance Reconciliation (actual stock untouched)",
      "Guided Ask NAC Intelligence, Structured Print Preview & Weekly XLSX Export",
      "Staff Training Source Review & Fictional Opening/Closing SOP Rehearsals",
    ]),
  }),
  Object.freeze({
    id: "gated-reconciliation",
    badge: "Gated",
    title: "Gated Pending Source Reconciliation",
    summary: "Blocked from live activation until current Foodics native IDs and Airtable recipes are approved.",
    items: Object.freeze([
      "Live Foodics Native Catalogue & 884 Recipe BOM Activation (0 operational approvals; canonical IDs NULL)",
      "Verified 25 Dec 2026 Read-Only Foodics Audit: 1,699 inventory items, 719 products, 465 cross-type SKU collisions (0 same-name overlaps) — entity type + native UUID keying is mandatory",
      "Verified 26 Dec 2026 Airtable/Foodics Three-Way Audit: 6 quantity drifts, 1 Sea Bass watercress exception, 7 January cards (6 identity candidates, 1 no-match), Burnt Vanilla Cheesecake (0 live BOM lines) — all gated pending Khobar sign-off",
    ]),
  }),
]);

export function presentationTourAllowed({ hostname, search, profile, canAccessNav } = {}) {
  return (
    isRestaurantLoopback(hostname)
    && new URLSearchParams(search || "").get("demo-evidence") === "1"
    && profile?.assignmentPending !== true
    && canProfileReadBranch(profile, BRANCH)
    && typeof canAccessNav === "function"
    && canAccessNav("overview") === true
  );
}

export function clampTourIndex(index) {
  const n = Number(index);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n >= PRESENTATION_STOPS.length) return PRESENTATION_STOPS.length - 1;
  return Math.floor(n);
}

export function canJumpToStop(stop, canAccessNav) {
  if (!stop) return false;
  if (stop.externalHref) return true;
  if (!stop.view) return false;
  return typeof canAccessNav === "function" && canAccessNav(stop.view) === true;
}

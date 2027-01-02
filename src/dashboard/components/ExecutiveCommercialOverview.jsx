import React, { useEffect, useMemo, useState } from "react";
import { Database, FileSearch, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useLiveCommercialData } from "../hooks/useLiveCommercialData";
import {
  UNAVAILABLE_LABEL,
  formatCountMetric,
  formatPercentMetric,
  formatSarMetric,
} from "../services/liveCommercialDataService";
import ReconciliationEvidenceDrawer from "./ReconciliationEvidenceDrawer";
import DataStateBadge from "./DataStateBadge";
import SalesBasisPills from "./SalesBasisPills";
import DriveReconnectButton from "./DriveReconnectButton";
import {
  BranchComparisonChart,
  CategoryMixChart,
  ComparisonBars,
  MarginWastageIndicator,
  WastageBreakdownChart,
} from "./charts/EnterpriseCharts";
import ManagerSalesTrend from "./charts/ManagerSalesTrend";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import { useWeeklyReporting } from "../hooks/useWeeklyReporting";
import { useRbacOptional } from "../context/RbacContext";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { resolveOverviewCommercialBranch } from "../utils/overviewCommercialBranch";
import { navigateAdminView } from "../lib/adminNavigate";
import { BRAND_CONFIG } from "../../config/brandConfig";
import { commercialDateWindow } from "../services/commercialDateScope";
import { branchDashboardName } from "../config/branchDisplayConfig";

import { fetchPaymentMix } from "../services/paymentMixService";
import { fetchBranchCommercialComparison } from "../services/branchComparisonService";
import {
  channelMixFromOrders,
  periodComparison,
  wastageDepartmentBreakdown,
  wastageShareOfSales,
} from "../services/executiveChartData";
import "../styles/executive-commercial-overview.css";
import "../styles/nac-premium-system.css";
import "../theme/enterpriseDesignSystem.css";

function formatSnapshotTime(value) {
  const timestamp = Date.parse(value || "");
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat("en-GB", {dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Riyadh"}).format(new Date(timestamp)) + " Riyadh";
}

function statusClass(status) {
  if (status === "live") return "is-live";
  if (status === "lagged") return "is-lagged";
  return "is-unavailable";
}

function statusLabel(status) {
  if (status === "live") return "Live";
  if (status === "lagged") return "Sync Lag";
  return UNAVAILABLE_LABEL;
}

function DeltaBadge({ value }) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return <span>No prior delta</span>;
  }
  const n = Number(value);
  return (
    <span className={"nac-exec-delta " + (n >= 0 ? "is-up" : "is-down")}>
      {formatPercentMetric(n, { decimals: 1, signed: true })} vs. prior half
    </span>
  );
}

export function CommercialEvidenceDrawer({ open, initialTab = "freshness", snapshot, loading = false, onClose, onOpenBomDrawer }) {
  const [tab, setTab] = useState(initialTab);
  const sourcesPending = loading || Boolean(snapshot?.pendingSources);
  const emptyEvidenceLabel = sourcesPending ? "Loading evidence…" : UNAVAILABLE_LABEL;

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const tabs = [
    { id: "freshness", label: "Data Availability" },
    { id: "orders", label: "Daily POS Orders" },
    { id: "reconciliation", label: "Cash-Up vs. Foodics" },
    { id: "menu", label: "Menu Engineering" },
    { id: "staff", label: "Sales by Creator" },
  ];

  return (
    <div
      className="nac-evidence-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Commercial Evidence and Data Availability"
      data-testid="commercial-evidence-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="nac-evidence-drawer">
        <header className="nac-evidence-head">
          <div>
            <p className="nac-exec-kicker">On-Demand Evidence · Read-Only Connected Sources</p>
            <h3>Source Audit &amp; Underlying Records</h3>
          </div>
          <button
            type="button"
            className="nac-exec-pill-btn"
            onClick={() => onClose?.()}
            aria-label="Close evidence drawer"
          >
            <X size={14} /> Close
          </button>
        </header>

        <nav className="nac-evidence-tabs" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={"nac-evidence-tab" + (tab === item.id ? " is-active" : "")}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
          {onOpenBomDrawer ? (
            <button
              type="button"
              className="nac-evidence-tab"
              onClick={() => {
                onClose?.();
                onOpenBomDrawer();
              }}
            >
              BOM / Airtable Audit
            </button>
          ) : null}
        </nav>

        <div className="nac-evidence-body">
          {tab === "freshness" ? (
            snapshot?.availabilityMatrix?.length ? <table className="nac-evidence-table">
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Status</th>
                  <th>Fresh Through</th>
                  <th>Coverage &amp; Source</th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.availabilityMatrix || []).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.domain}</strong>
                      <div className="nac-exec-rank-sub">{row.source}</div>
                    </td>
                    <td>
                      <DataStateBadge
                        state={row.dataState || (row.status === "live" ? "live" : row.status === "stale" || row.status === "lagged" ? "stale" : "unavailable")}
                        lastUpdated={row.freshThrough}
                      />
                    </td>
                    <td>{row.freshThrough}</td>
                    <td>
                      <div>{row.coverage}</div>
                      <div className="nac-exec-rank-sub">{row.note}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table> : <p className="nac-exec-panel-sub">Source availability: {emptyEvidenceLabel}</p>
          ) : null}
          {tab === "freshness" ? (
            <div className="nac-exec-panel-sub">
              {snapshot?.availabilityMatrix?.find((row) => row.id === "drive_sync")?.status === "live"
                ? "Google Drive is connected."
                : sourcesPending && !snapshot?.availabilityMatrix?.some((row) => row.id === "drive_sync" && row.status === "stale")
                  ? "Google Drive: Checking connection status…"
                  : <><span>Google Drive: {snapshot?.availabilityMatrix?.find((row) => row.id === "drive_sync")?.status === "stale" ? "Reconnect required." : "Connection status unavailable."}</span> <DriveReconnectButton /></>}
            </div>
          ) : null}

          {tab === "orders" ? (
            snapshot?.orders?.dailySeries?.length ? (
              <table className="nac-evidence-table">
                <thead>
                  <tr>
                    <th>Business Date</th>
                    <th>Ex-VAT Net</th>
                    <th>Gross</th>
                    <th>15% VAT</th>
                    <th>Covers</th>
                    <th>Orders</th>
                    <th>Avg Ticket</th>
                  </tr>
                </thead>
                <tbody>
                  {[...snapshot.orders.dailySeries].reverse().map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{formatSarMetric(d.netSales, { decimals: 2 })}</td>
                      <td>{formatSarMetric(d.grossSales, { decimals: 2 })}</td>
                      <td>{formatSarMetric(d.vatAmount, { decimals: 2 })}</td>
                      <td>{formatCountMetric(d.covers)}</td>
                      <td>{formatCountMetric(d.orders)}</td>
                      <td>{formatSarMetric(d.avgCheck, { decimals: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="nac-exec-panel-sub">Daily POS orders: {emptyEvidenceLabel}</p>
            )
          ) : null}

          {tab === "reconciliation" ? (
            snapshot?.reconciliation?.rows?.length ? (
              <>
                <p className="nac-exec-panel-sub" style={{ marginBottom: 12 }}>
                  Source: <code>commerce_reconciliation</code> ({snapshot.reconciliation.earliestDate} to{" "}
                  {snapshot.reconciliation.latestDate}). Showing latest {snapshot.reconciliation.rows.length} reconciled days.
                </p>
                <table className="nac-evidence-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Cash-Up</th>
                      <th>Foodics Ex-VAT</th>
                      <th>Diff</th>
                      <th>Variance %</th>
                      <th>Historical Foodics</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.reconciliation.rows.map((r) => (
                      <tr key={r.businessDate}>
                        <td>{r.businessDate}</td>
                        <td>{formatSarMetric(r.cashUpSales)}</td>
                        <td>{formatSarMetric(r.postDiscountExVat ?? r.foodicsSales)}</td>
                        <td>{formatSarMetric(r.absoluteDifference)}</td>
                        <td>{formatPercentMetric(r.percentageDifference, { decimals: 2, signed: true })}</td>
                        <td>{formatSarMetric(r.historicalFoodicsSales)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {snapshot.reconciliation.rows.some((r) => r.auditNote) ? (
                  <div className="nac-ent-muted" data-testid="recon-audit-history">
                    {snapshot.reconciliation.rows.filter((r) => r.auditNote).map((r) => (
                      <p key={r.businessDate}>{r.businessDate}: {r.auditNote}</p>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="nac-exec-panel-sub">Cash-Up vs. Foodics reconciliation: {emptyEvidenceLabel}</p>
            )
          ) : null}

          {tab === "menu" ? (
            snapshot?.menuEngineering?.topItems?.length ? (
              <table className="nac-evidence-table">
                <thead>
                  <tr>
                    <th>Menu Item</th>
                    <th>Class</th>
                    <th>Qty</th>
                    <th>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.menuEngineering.topItems.map((item) => (
                    <tr key={item.label}>
                      <td style={{ textTransform: "capitalize" }}>{item.label}</td>
                      <td>{item.classification}</td>
                      <td>{formatCountMetric(item.quantity)}</td>
                      <td>{formatSarMetric(item.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="nac-exec-panel-sub">Menu engineering: {emptyEvidenceLabel}</p>
            )
          ) : null}

          {tab === "staff" ? (
            snapshot?.creatorSales?.leaders?.length ? (
              <table className="nac-evidence-table">
                <thead>
                  <tr>
                    <th>Creator</th>
                    <th>Net Sales</th>
                    <th>Orders</th>
                    <th>Guests</th>
                    <th>Avg Check</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.creatorSales.leaders.map((c) => (
                    <tr key={c.label}>
                      <td style={{ textTransform: "capitalize" }}>{c.label}</td>
                      <td>{formatSarMetric(c.netSales)}</td>
                      <td>{formatCountMetric(c.orders)}</td>
                      <td>{formatCountMetric(c.guests)}</td>
                      <td>{formatSarMetric(c.avgCheck, { decimals: 1 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="nac-exec-panel-sub">Creator sales: {emptyEvidenceLabel}</p>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Compact header button for IntelligenceHub to open Data Availability & Freshness on demand.
 */
export function DataAvailabilityTrigger({ branchId = null }) {
  const [open, setOpen] = useState(false);
  const rbac=useRbacOptional();
  const filters=usePlatformFiltersOptional();
  const permittedBranch=resolveOverviewCommercialBranch(branchId || filters?.branch,rbac?.profile);
  const scope=commercialDateWindow("30");
  const { snapshot, loading } = useLiveCommercialData({ branchId:permittedBranch || "unavailable", days:scope.days,endDate:scope.endDate, enabled:open&&Boolean(permittedBranch) });

  return (
    <>
      <button
        type="button"
        className="nac-exec-pill-btn"
        onClick={() => setOpen(true)}
        disabled={!permittedBranch}
        data-testid="intelligence-data-availability-btn"
      >
        <Database size={14} />
        Data Availability
      </button>
      <CommercialEvidenceDrawer
        open={open&&Boolean(permittedBranch)}
        initialTab="freshness"
        snapshot={loading ? null : snapshot}
        loading={loading}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export default function ExecutiveCommercialOverview({ branchId = "khobar", enabled = true, networkOverview = false }) {
  const [periodMode, setPeriodMode] = useState("30");
  const [rankTab, setRankTab] = useState("menu");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceTab, setEvidenceTab] = useState("freshness");
  const [bomDrawerOpen, setBomDrawerOpen] = useState(false);

  const requestedWindow = commercialDateWindow(periodMode);
  const { days, endDate } = requestedWindow;
  const requestedStart = new Date(Date.parse(endDate + "T00:00:00Z") - (days - 1) * 86400000).toISOString().slice(0, 10);
  const rbac = useRbacOptional();
  const { snapshot, loading, refreshing, error, reload } = useLiveCommercialData({
    branchId,
    days,
    endDate,
    enabled,
    progressive:true,
  });
  const { coverage } = useOperationalCoverage({ branchId, enabled });
  const { snapshot: weeklySnapshot, loading: weeklyLoading } = useWeeklyReporting({
    branchId,
    profile: rbac?.profile,
    enabled,
  });
  const [paymentMix, setPaymentMix] = useState(null);
  const [branchComparison, setBranchComparison] = useState(null);

  useEffect(() => {
    setPaymentMix(null);
    setBranchComparison(null);
    if (!enabled || !detailsOpen) return undefined;
    let cancelled = false;
    fetchPaymentMix({ branchId }).then((result) => {
      if (!cancelled) setPaymentMix(result);
    });
    fetchBranchCommercialComparison({ profile: rbac?.profile, days, endDate }).then((result) => {
      if (!cancelled) setBranchComparison(result);
    });
    return () => {
      cancelled = true;
    };
  }, [branchId, enabled, detailsOpen, rbac?.profile, days, endDate]);

  useEffect(() => {
    const onDriveOAuthComplete = () => {
      reload();
    };
    window.addEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
    return () => window.removeEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
  }, [reload]);

  const openEvidence = (tabId) => {
    setEvidenceTab(tabId);
    setEvidenceOpen(true);
  };

  const orders = snapshot?.orders;
  const recon = snapshot?.reconciliation;
  const rollup = snapshot?.menuRollup;
  const reviews = snapshot?.reviewTracking;
  const snapshots = snapshot?.googleSnapshots;
  const ordersPartial = orders?.windowCoverage?.complete === false;
  const sourcesPending = Boolean(snapshot?.pendingSources);
  const driveStatus = snapshot?.availabilityMatrix?.find((row) => row.id === "drive_sync")?.status;
  // An empty alerts array is not a verified zero until all alert-producing
  // sources are known: complete selected orders, reconciliation and Drive.
  const alertsComplete = Boolean(snapshot && !sourcesPending && !snapshot.errors?.length && !error
    && snapshot.configured === true
    && orders?.status === "live" && orders.windowCoverage?.complete === true
    && recon?.status === "live" && recon.latestDate
    && ["live","stale"].includes(driveStatus));
  const snapshotTime = formatSnapshotTime(snapshot?.fetchedAt);
  const trendSeries = orders?.dailySeries || [];
  const channelMix = useMemo(() => channelMixFromOrders(orders), [orders]);
  const comparison = useMemo(() => periodComparison(orders), [orders]);
  const wastageSplit = useMemo(() => weeklySnapshot?.stock?.lastMappedEntryDate ? wastageDepartmentBreakdown(weeklySnapshot.stock) : {boh:null,bar:null}, [weeklySnapshot?.stock]);
  // V3 describes operational quantities, not posted accounting cost.
  const v3Stock = weeklySnapshot?.stock?.source === "v3_wastage_workbook" && weeklySnapshot.stock.lastMappedEntryDate ? weeklySnapshot.stock : null;
  const v3WasteRows = v3Stock ? ["boh_menu_waste", "boh_production_waste", "boh_raw_waste", "bar_products_waste", "bar_production_waste", "bar_raw_waste"]
    .reduce((count, key) => count + (v3Stock.john?.[key]?.length || 0), 0) : null;
  const wastageShare = wastageShareOfSales({
    wastageValue: null,
    netSales: orders?.netSales,
  });

  return (
    <section
      className="nac-exec-commercial"
      aria-label="Executive Commercial Overview"
      data-testid="executive-commercial-overview"
    >
      <header className="nac-exec-head nac-overview-hero">
        <div>
          <p className="nac-exec-kicker">{BRAND_CONFIG.copy.commandCenter}</p>
          <h2 className="nac-exec-title">Commercial overview · {branchDashboardName(branchId)}</h2>
          <p className="nac-exec-sub">
            {loading && !snapshot && !error
              ? "Loading completed-order performance…"
              : orders?.latestDate
                ? requestedWindow.label + " · " + requestedStart + " to " + endDate + " · " + (orders.windowCoverage?.complete === false ? "covered revenue only" : "completed net sales, Ex-VAT")
                : error
                  ? requestedWindow.label + " · " + requestedStart + " to " + endDate + " · Completed-order performance is Unavailable"
                  : requestedWindow.label + " · " + requestedStart + " to " + endDate + " · No verified completed orders for this window"}
          </p>
          {networkOverview && <p className="nac-exec-scope-note" data-testid="network-overview-note">
            {branchId !== "unavailable" ? branchDashboardName(branchId) + " only · Not a network total" : "Commercial sales unavailable for your branch access"}
          </p>}
        </div>

        <div className="nac-exec-controls">
          <div className="nac-exec-window-group" role="group" aria-label="Commercial date window">
            {[
              { id: "today", label: "Today" },
              { id: "mtd", label: "MTD" },
              { id: "7", label: "7D" },
              { id: "14", label: "14D" },
              { id: "30", label: "30D" },
              { id: "last_week", label: "Last Sun–Sat" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={"nac-exec-window-btn" + (periodMode === item.id ? " is-active" : "")}
                aria-pressed={periodMode === item.id}
                onClick={() => setPeriodMode(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="nac-ent-btn nac-ent-btn--secondary"
            onClick={reload}
            disabled={refreshing}
            aria-label="Refresh commercial data"
          >
            Refresh
          </button>
        </div>
      </header>

      {error ? <p role="alert" className="nac-exec-source-notice">{error}{snapshotTime ? " · Last snapshot " + snapshotTime : ""}</p> : null}
      {loading && !snapshot && !error ? (
        <div className="nac-ent-kpi-strip nac-overview-kpis nac-overview-loading" role="status" aria-label="Loading commercial overview">
          {["Net sales · Ex-VAT", "Completed checks", "Average per check · Ex-VAT"].map((label) => (
            <article className="nac-ent-kpi" key={label}>
              <span className="nac-ent-kpi-label">{label}</span>
              <span className="nac-ent-skeleton__bar" aria-hidden="true"/>
              <span className="nac-ent-kpi-meta">Loading completed orders…</span>
            </article>
          ))}
        </div>
      ) : null}
      {(!loading || snapshot || error) && <>

      {snapshot?.pendingSources && <p className="nac-exec-source-notice" role="status">Current revenue evidence loaded. Other connected sources are loading…</p>}
      <div className="nac-exec-section-head">
        <h3>Commercial snapshot</h3><span>Selected dates · Ex-VAT</span>
      </div>

      <div className="nac-ent-kpi-strip nac-overview-kpis" data-testid="overview-kpi-strip">
        <button type="button" className="nac-ent-kpi nac-overview-kpi--primary" onClick={() => openEvidence("orders")}>
          <span className="nac-ent-kpi-label">{orders?.windowCoverage?.complete === false && orders?.netSales != null ? "Covered net sales · Ex-VAT" : "Net sales · Ex-VAT"}</span>
          <span className={"nac-ent-kpi-value" + (orders?.netSales == null ? " is-unavailable" : "")}>
            {formatSarMetric(orders?.netSales, { decimals: 2 })}
          </span>
          <span className="nac-ent-kpi-meta">
            {orders?.windowCoverage ? orders.windowCoverage.available + "/" + orders.windowCoverage.expected + " dates with completed orders" : UNAVAILABLE_LABEL}
            {orders?.windowCoverage?.complete === false && " · incomplete period"}
          </span>
        </button>
        <button type="button" className="nac-ent-kpi" onClick={() => openEvidence("orders")}>
          <span className="nac-ent-kpi-label">{ordersPartial ? "Covered completed checks" : "Completed checks"}</span>
          <span className={"nac-ent-kpi-value" + (orders?.orderCount == null ? " is-unavailable" : "")}>
            {formatCountMetric(orders?.orderCount)}
          </span>
          <span className="nac-ent-kpi-meta">
            {formatCountMetric(orders?.covers)} covers
          </span>
        </button>
        <button type="button" className="nac-ent-kpi" onClick={() => openEvidence("orders")}>
          <span className="nac-ent-kpi-label">{ordersPartial ? "Average per covered check · Ex-VAT" : "Average per check · Ex-VAT"}</span>
          <span className={"nac-ent-kpi-value" + (orders?.avgTicket == null ? " is-unavailable" : "")}>
            {formatSarMetric(orders?.avgTicket, { decimals: 2 })}
          </span>
          <span className="nac-ent-kpi-meta">
            Per guest: {formatSarMetric(orders?.avgCheck, { decimals: 2 })}
          </span>
        </button>
      </div>

      <div className="nac-exec-section-head nac-exec-operations-head">
        <h3>Operations watch</h3><span>Source-specific dates · see each card</span>
      </div>
      <div className="nac-ent-kpi-strip nac-overview-kpis nac-overview-operations" data-testid="overview-operations-strip">
        <button type="button" className="nac-ent-kpi" onClick={() => navigateAdminView("weekly-reports")}>
          <span className="nac-ent-kpi-label">Wastage · last completed week</span>
          <span className={"nac-ent-kpi-value" + (v3WasteRows != null ? "" : " is-unavailable")}>
            {v3WasteRows != null ? formatCountMetric(v3WasteRows) + " mapped entries" : weeklyLoading ? "Loading" : UNAVAILABLE_LABEL}
          </span>
          <span className="nac-ent-kpi-meta">
            {v3WasteRows != null
              ? "V3 workbook · " + v3Stock.weekStart + " to " + v3Stock.weekEnding + " · mapped through " + v3Stock.lastMappedEntryDate + " · cost not mapped"
              : weeklyLoading ? "Loading V3 workbook evidence" : "No verified mapped wastage entries for this week"}
          </span>
        </button>
        <button type="button" className="nac-ent-kpi" onClick={() => navigateAdminView("reviews")}>
          <span className="nac-ent-kpi-label">Google rating</span>
          <span className={"nac-ent-kpi-value" + (snapshots?.rating == null ? " is-unavailable" : "")}>
            {snapshots?.rating == null ? (sourcesPending ? "Loading" : UNAVAILABLE_LABEL) : Number(snapshots.rating).toFixed(2)}
          </span>
          <span className="nac-ent-kpi-meta">
            {snapshots?.reviewCount != null
              ? formatCountMetric(snapshots.reviewCount) + " reviews" + (snapshots.latestDate ? " · " + snapshots.latestDate : "")
              : sourcesPending ? "Loading review evidence" : UNAVAILABLE_LABEL}
          </span>
        </button>
        <button type="button" className="nac-ent-kpi" onClick={() => openEvidence(snapshot?.alerts?.[0]?.id === "stale-recon" ? "reconciliation" : "freshness")}>
          <span className="nac-ent-kpi-label">{alertsComplete ? "Operational alerts" : "Known operational alerts"}</span>
          <span className={"nac-ent-kpi-value" + (!snapshot?.alerts?.length && !alertsComplete ? " is-unavailable" : "")}>
            {snapshot?.alerts?.length ? String(snapshot.alerts.length) : (alertsComplete ? "0" : sourcesPending ? "Checking" : "No known alerts")}
          </span>
          <span className="nac-ent-kpi-meta">
            {snapshot?.alerts?.[0]?.label ? snapshot.alerts[0].label + (!alertsComplete ? " · further sources unverified" : "") : (alertsComplete ? "No open alerts" : snapshot?.pendingSources ? "Sources loading" : "Coverage incomplete")}
          </span>
        </button>
      </div>

      {snapshot?.alerts?.length ? (
        <details className="nac-exec-alert-disclosure" data-testid="overview-alerts">
          <summary>Review {snapshot.alerts.length} {snapshot.alerts.length === 1 ? "alert" : "alerts"}</summary>
          <div className="nac-alert-bar">
            {snapshot.alerts.map((alert) => (
              <button key={alert.id} type="button" className="nac-alert-chip"
                onClick={() => openEvidence(alert.id === "stale-recon" ? "reconciliation" : "freshness")}>
                {alert.label}
              </button>
            ))}
          </div>
        </details>
      ) : null}

      {/* Actionable Insights Strip */}
      {snapshot?.insights?.length ? (
        <section className="nac-exec-insights" aria-label="Evidence-backed insights">
          <div className="nac-exec-section-head">
            <h3 className="nac-exec-panel-title">
              <ShieldCheck size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              Evidence-Backed Insights
            </h3>
            <span className="nac-exec-panel-sub">Derived strictly from live connected tables — click for evidence</span>
          </div>
          <div className="nac-exec-insights-grid">
            {snapshot.insights.slice(0, 4).map((ins) => (
              <button
                key={ins.id}
                type="button"
                className={"nac-exec-insight-card is-" + ins.severity}
                onClick={() => openEvidence(ins.evidenceTab || "freshness")}
              >
                <div className="nac-exec-insight-cat">{ins.category}</div>
                <p className="nac-exec-insight-title">{ins.title}</p>
                <p className="nac-exec-insight-detail">{ins.detail}</p>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Trends & Top Performers */}
      <div className="nac-exec-two-col">
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <div>
              <h3 className="nac-exec-panel-title">Daily performance · {days}D</h3>
              <p className="nac-exec-panel-sub">
                Completed orders · {orders?.earliestDate || "Unavailable"} to {orders?.latestDate || "Unavailable"}
              </p>
            </div>
            <button type="button" className="nac-exec-pill-btn" onClick={() => openEvidence("orders")}>
              Inspect days
            </button>
          </div>
          <ManagerSalesTrend series={trendSeries} endDate={endDate} days={days}/>
        </div>

        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <div>
              <h3 className="nac-exec-panel-title">Connected Leaders</h3>
              <p className="nac-exec-panel-sub">Foodics observations · selected period</p>
            </div>
            <div className="nac-exec-tab-switch">
              <button
                type="button"
                className={"nac-exec-tab-btn" + (rankTab === "menu" ? " is-active" : "")}
                aria-pressed={rankTab === "menu"}
                onClick={() => setRankTab("menu")}
              >
                Menu
              </button>
              <button
                type="button"
                className={"nac-exec-tab-btn" + (rankTab === "staff" ? " is-active" : "")}
                aria-pressed={rankTab === "staff"}
                onClick={() => setRankTab("staff")}
              >
                Staff
              </button>
            </div>
          </div>

          {rankTab === "menu" ? (
            snapshot?.menuEngineering?.topItems?.length ? (
              <ul className="nac-exec-rank-list">
                {snapshot.menuEngineering.topItems.slice(0, 5).map((item) => (
                  <li key={item.label} className="nac-exec-rank-item">
                    <div>
                      <span className="nac-exec-rank-name">{item.label}</span>
                      <span className="nac-exec-rank-sub">
                        {item.classification} · {formatCountMetric(item.quantity)} sold
                      </span>
                    </div>
                    <span className="nac-exec-rank-val">{formatSarMetric(item.sales)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="nac-exec-panel-sub">Menu engineering: {sourcesPending ? "Loading evidence…" : UNAVAILABLE_LABEL}</p>
            )
          ) : snapshot?.creatorSales?.leaders?.length ? (
            <ul className="nac-exec-rank-list">
              {snapshot.creatorSales.leaders.slice(0, 5).map((c) => (
                <li key={c.label} className="nac-exec-rank-item">
                  <div>
                    <span className="nac-exec-rank-name">{c.label}</span>
                    <span className="nac-exec-rank-sub">
                      {formatCountMetric(c.orders)} orders · {formatCountMetric(c.guests)} guests
                    </span>
                  </div>
                  <span className="nac-exec-rank-val">{formatSarMetric(c.netSales)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="nac-exec-panel-sub">Staff creator sales: {sourcesPending ? "Loading evidence…" : UNAVAILABLE_LABEL}</p>
          )}
        </div>
      </div>

      <details className="nac-exec-panel" onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
        <summary>Commercial breakdown &amp; guest activity</summary>
      <div className="nac-exec-two-col">
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Channel mix</h3>
            <p className="nac-exec-panel-sub">Sales by order type</p>
          </div>
          <CategoryMixChart
            parts={channelMix.map((row) => ({ label: row.label, value: row.value }))}
            label="Channel mix"
          />
        </div>
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Payment mix</h3>
            <p className="nac-exec-panel-sub">
              Latest available day · Cash-Up facts{paymentMix?.latestDate ? " · " + paymentMix.latestDate : ""}
            </p>
          </div>
          <CategoryMixChart
            parts={paymentMix?.parts || []}
            label="Payment mix"
          />
        </div>
      </div>

      <div className="nac-exec-two-col">
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Period comparison</h3>
            <p className="nac-exec-panel-sub">Current 7 days vs prior 7 days · Ex-VAT</p>
          </div>
          <ComparisonBars current={comparison.current} prior={comparison.prior} />
        </div>
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Wastage vs sales</h3>
            <p className="nac-exec-panel-sub">Operational quantities and verified monetary costs are separate</p>
          </div>
          <MarginWastageIndicator
            marginPct={null}
            wastageValue={null}
            wastageState={coverage?.wastage?.state || "unavailable"}
          />
          <WastageBreakdownChart
            boh={wastageSplit.boh}
            bar={wastageSplit.bar}
            sharePct={wastageShare}
          />
        </div>
      </div>

      {branchComparison?.rows?.length ? (
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Permitted branch comparison</h3>
            <p className="nac-exec-panel-sub">Same selected dates through {endDate} · Unauthorized and incomplete periods are not ranked.</p>
          </div>
          {branchComparison.reason && <p className="nac-exec-panel-sub">{branchComparison.reason}</p>}
          <BranchComparisonChart rows={branchComparison.rows} />
        </div>
      ) : null}

      <div className="nac-exec-two-col">
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Weekday &amp; Order Type</h3>
          </div>
          {orders?.weekdayBreakdown?.length ? (
            <table className="nac-prem-table">
              <thead>
                <tr>
                  <th>Weekday</th>
                  <th className="num">Ex-VAT Net</th>
                  <th className="num">Orders</th>
                  <th className="num">Covers</th>
                </tr>
              </thead>
              <tbody>
                {orders.weekdayBreakdown.map((row) => (
                  <tr key={row.weekday}>
                    <td>{row.weekday}</td>
                    <td className="num">{formatSarMetric(row.exVatNetSales, { decimals: 2 })}</td>
                    <td className="num">{formatCountMetric(row.orders)}</td>
                    <td className="num">{formatCountMetric(row.covers)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="nac-exec-panel-sub">Weekday breakdown: {UNAVAILABLE_LABEL}</p>
          )}
          {orders?.orderTypeBreakdown?.length ? (
            <table className="nac-prem-table">
              <thead>
                <tr>
                  <th>Order type</th>
                  <th className="num">Ex-VAT Net</th>
                  <th className="num">Orders</th>
                </tr>
              </thead>
              <tbody>
                {orders.orderTypeBreakdown.map((row) => (
                  <tr key={row.orderType}>
                    <td>{row.orderType}</td>
                    <td className="num">{formatSarMetric(row.exVatNetSales, { decimals: 2 })}</td>
                    <td className="num">{formatCountMetric(row.orders)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <h3 className="nac-exec-panel-title">Guest Menu &amp; Review Pulse</h3>
          </div>
          <p>QR scans: {formatCountMetric(rollup?.qrScans)}</p>
          <p>Item funnel sessions: {formatCountMetric(rollup?.itemOpens)}</p>
          {rollup?.basis && <p className="nac-ent-muted">{rollup.coverage?.label} · {rollup.reason || rollup.basis}</p>}
          <p>
            Google rating: {snapshots?.rating == null ? UNAVAILABLE_LABEL : Number(snapshots.rating).toFixed(2)}
            {snapshots?.latestDate ? " · " + snapshots.latestDate : ""}
          </p>
          {orders?.zeroValueCompletedOrders ? (
            <p>Zero-value completed orders: {formatCountMetric(orders.zeroValueCompletedOrders)}</p>
          ) : orders?.status === "live" ? (
            <p>Zero-value completed orders: 0</p>
          ) : (
            <p>Zero-value completed orders: {UNAVAILABLE_LABEL}</p>
          )}
        </div>
      </div>

      </details>

      <CommercialEvidenceDrawer
        open={evidenceOpen}
        initialTab={evidenceTab}
        snapshot={snapshot}
        onClose={() => setEvidenceOpen(false)}
        onOpenBomDrawer={() => setBomDrawerOpen(true)}
      />

      <ReconciliationEvidenceDrawer
        open={bomDrawerOpen}
        onClose={() => setBomDrawerOpen(false)}
      />
      </>}
    </section>
  );
}

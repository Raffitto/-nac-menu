import React, { useEffect, useState } from "react";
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
import "../styles/executive-commercial-overview.css";
import "../styles/nac-premium-system.css";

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

function DailySalesBarChart({ series }) {
  if (!Array.isArray(series) || series.length === 0) {
    return <p className="nac-exec-panel-sub">Daily sales trend: {UNAVAILABLE_LABEL}</p>;
  }
  const maxSales = Math.max(...series.map((d) => d.netSales || 0), 1);
  const width = Math.max(420, series.length * 22);
  const height = 160;
  const padBottom = 26;
  const usableHeight = height - padBottom - 10;
  const barWidth = Math.max(10, Math.floor((width - 20) / series.length) - 5);

  return (
    <div className="nac-exec-chart-wrap" aria-label="Daily net sales trend">
      <svg
        className="nac-exec-bar-svg"
        viewBox={"0 0 " + width + " " + height}
        preserveAspectRatio="none"
        role="img"
      >
        {series.map((d, idx) => {
          const barH = Math.max(4, Math.round(((d.netSales || 0) / maxSales) * usableHeight));
          const x = 10 + idx * (barWidth + 5);
          const y = height - padBottom - barH;
          const showLabel = idx === 0 || idx === series.length - 1 || idx % Math.max(1, Math.floor(series.length / 5)) === 0;
          return (
            <g key={d.date}>
              <rect
                className="nac-exec-bar-rect"
                x={x}
                y={y}
                width={barWidth}
                height={barH}
                rx={3}
              >
                <title>
                  {d.date}: {formatSarMetric(d.netSales)} · {formatCountMetric(d.covers)} covers
                </title>
              </rect>
              {showLabel ? (
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  opacity="0.65"
                >
                  {d.date.slice(5)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CommercialEvidenceDrawer({ open, initialTab = "freshness", snapshot, onClose, onOpenBomDrawer }) {
  const [tab, setTab] = useState(initialTab);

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
            <table className="nac-evidence-table">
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
            </table>
          ) : null}
          {tab === "freshness" ? (
            <p className="nac-exec-panel-sub">
              Drive Sync: Reconnect Required. <DriveReconnectButton />
            </p>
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
              <p className="nac-exec-panel-sub">Daily POS orders: {UNAVAILABLE_LABEL}</p>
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
                      <th>Foodics</th>
                      <th>Diff</th>
                      <th>Variance %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.reconciliation.rows.map((r) => (
                      <tr key={r.businessDate}>
                        <td>{r.businessDate}</td>
                        <td>{formatSarMetric(r.cashUpSales)}</td>
                        <td>{formatSarMetric(r.foodicsSales)}</td>
                        <td>{formatSarMetric(r.absoluteDifference)}</td>
                        <td>{formatPercentMetric(r.percentageDifference, { decimals: 2, signed: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <p className="nac-exec-panel-sub">Cash-Up vs. Foodics reconciliation: {UNAVAILABLE_LABEL}</p>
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
              <p className="nac-exec-panel-sub">Menu engineering: {UNAVAILABLE_LABEL}</p>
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
              <p className="nac-exec-panel-sub">Creator sales: {UNAVAILABLE_LABEL}</p>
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
export function DataAvailabilityTrigger({ branchId = "khobar" }) {
  const [open, setOpen] = useState(false);
  const { snapshot, loading } = useLiveCommercialData({ branchId, days: 30, enabled: open });

  return (
    <>
      <button
        type="button"
        className="nac-exec-pill-btn"
        onClick={() => setOpen(true)}
        data-testid="intelligence-data-availability-btn"
      >
        <Database size={14} />
        Data Availability
      </button>
      <CommercialEvidenceDrawer
        open={open}
        initialTab="freshness"
        snapshot={loading ? null : snapshot}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export default function ExecutiveCommercialOverview({ branchId = "khobar", enabled = true }) {
  const [days, setDays] = useState(30);
  const [rankTab, setRankTab] = useState("menu");
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceTab, setEvidenceTab] = useState("freshness");
  const [bomDrawerOpen, setBomDrawerOpen] = useState(false);

  const { snapshot, loading, refreshing, reload } = useLiveCommercialData({
    branchId,
    days,
    enabled,
  });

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
  const trendSeries = (orders?.dailySeries || []).slice(days === 7 ? -7 : -14);

  return (
    <section
      className="nac-exec-commercial"
      aria-label="Executive Commercial Overview"
      data-testid="executive-commercial-overview"
    >
      <header className="nac-exec-head">
        <div>
          <div className="nac-brand-lockup">
            <img src="/brand/logo_gold.svg" alt="NAC Hospitality" />
            <span>NAC Hospitality</span>
          </div>
          <p className="nac-exec-kicker">Executive Command Center · Completed orders only</p>
          <h2 className="nac-exec-title">NAC Al Khobar — Commercial Overview</h2>
          <SalesBasisPills />
          <p className="nac-exec-sub">
            {loading
              ? "Loading live connected POS, menu engineering, reconciliation, and digital menu rollups…"
              : orders?.latestDate
                ? "POS verified through " + orders.latestDate + " · Primary revenue is Ex-VAT Net Sales"
                : "Read-only commercial summary · Missing feeds render as Unavailable"}
          </p>
        </div>

        <div className="nac-exec-controls">
          <div className="nac-exec-window-group" role="group" aria-label="Commercial date window">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                className={"nac-exec-window-btn" + (days === d ? " is-active" : "")}
                onClick={() => setDays(d)}
              >
                {d}D
              </button>
            ))}
          </div>

          <button
            type="button"
            className="nac-exec-pill-btn"
            onClick={() => openEvidence("freshness")}
            data-testid="open-data-availability-btn"
          >
            <Database size={14} /> Data Availability
          </button>

          <button
            type="button"
            className="nac-exec-pill-btn"
            onClick={() => setBomDrawerOpen(true)}
          >
            <FileSearch size={14} /> BOM Audit
          </button>

          <button
            type="button"
            className="nac-exec-pill-btn"
            onClick={reload}
            disabled={refreshing}
            aria-label="Refresh commercial data"
          >
            <RefreshCw size={14} className={refreshing ? "nac-bi-spin" : ""} /> Refresh
          </button>
        </div>
      </header>

      {snapshot?.alerts?.length ? (
        <div className="nac-alert-bar" data-testid="overview-alerts">
          {snapshot.alerts.map((alert) => (
            <button
              key={alert.id}
              type="button"
              className="nac-alert-chip"
              onClick={() => openEvidence(alert.id === "stale-recon" ? "reconciliation" : "freshness")}
            >
              {alert.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="nac-exec-kpi-grid">
        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("orders")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Ex-VAT Net Sales</span>
            <span className={"nac-exec-status-pill " + statusClass(orders?.status)}>
              {statusLabel(orders?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (orders?.netSales == null ? " is-unavailable" : "")}>
            {formatSarMetric(orders?.netSales, { decimals: 2 })}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>VAT-Inclusive Gross {formatSarMetric(orders?.grossSales, { decimals: 2 })}</span>
            <span>15% VAT {formatSarMetric(orders?.vatAmount, { decimals: 2 })}</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("orders")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Completed Orders</span>
            <span className={"nac-exec-status-pill " + statusClass(orders?.status)}>
              {statusLabel(orders?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (orders?.orderCount == null ? " is-unavailable" : "")}>
            {formatCountMetric(orders?.orderCount)}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>{orders?.covers == null ? UNAVAILABLE_LABEL : formatCountMetric(orders.covers) + " covers"}</span>
            <span>{orders?.openOrders != null ? orders.openOrders + " open excluded" : UNAVAILABLE_LABEL}</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("orders")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Covers</span>
            <span className={"nac-exec-status-pill " + statusClass(orders?.status)}>
              {statusLabel(orders?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (orders?.covers == null ? " is-unavailable" : "")}>
            {formatCountMetric(orders?.covers)}
          </div>
          <div className="nac-exec-kpi-meta">
            <DeltaBadge value={orders?.deltas?.coversPct} />
            <span>Completed covers only</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("orders")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Avg Ticket</span>
            <span className={"nac-exec-status-pill " + statusClass(orders?.status)}>
              {statusLabel(orders?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (orders?.avgTicket == null ? " is-unavailable" : "")}>
            {formatSarMetric(orders?.avgTicket, { decimals: 2 })}
          </div>
          <div className="nac-exec-kpi-meta">
            <DeltaBadge value={orders?.deltas?.netSalesPct} />
            <span>
              WoW {formatPercentMetric(orders?.wow?.deltaPct, { decimals: 1, signed: true })} · 4-wk norm{" "}
              {formatPercentMetric(orders?.fourWeekNorm?.deltaPct, { decimals: 1, signed: true })}
            </span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("reconciliation")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Cash-Up vs. Foodics</span>
            <span className={"nac-exec-status-pill " + statusClass(recon?.status)}>
              {statusLabel(recon?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (recon?.avgAbsVariancePct == null ? " is-unavailable" : "")}>
            {recon?.avgAbsVariancePct != null
              ? formatPercentMetric(recon.avgAbsVariancePct, { decimals: 2 })
              : UNAVAILABLE_LABEL}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>{recon?.daysCount ? recon.daysCount + " reconciled days" : "No rows"}</span>
            <span>{recon?.latestDate ? "Thru " + recon.latestDate : UNAVAILABLE_LABEL}</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("freshness")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Menu &amp; QR Scans</span>
            <span className={"nac-exec-status-pill " + statusClass(rollup?.status)}>
              {statusLabel(rollup?.status)}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (rollup?.qrScans == null ? " is-unavailable" : "")}>
            {formatCountMetric(rollup?.qrScans)}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>{rollup?.itemOpens != null ? formatCountMetric(rollup.itemOpens) + " item opens" : UNAVAILABLE_LABEL}</span>
            <span>Rollup RPC</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("freshness")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Review Pulse</span>
            <DataStateBadge
              value={snapshots?.rating}
              available={snapshots?.rating != null}
              lastUpdated={snapshots?.latestDate}
            />
          </div>
          <div className={"nac-exec-kpi-value" + (snapshots?.rating == null ? " is-unavailable" : "")}>
            {snapshots?.rating == null ? UNAVAILABLE_LABEL : Number(snapshots.rating).toFixed(2)}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>
              {snapshots?.reviewCount != null
                ? formatCountMetric(snapshots.reviewCount) + " Google reviews"
                : reviews?.totalReviews != null
                  ? formatCountMetric(reviews.totalReviews) + " tracked"
                  : UNAVAILABLE_LABEL}
            </span>
            <span>{snapshots?.latestDate || "Snapshot date unavailable"}</span>
          </div>
        </button>

        <button type="button" className="nac-exec-kpi-card" onClick={() => openEvidence("orders")}>
          <div className="nac-exec-kpi-top">
            <span className="nac-exec-kpi-label">Open Orders</span>
            <span className={"nac-exec-status-pill " + (orders?.openOrders ? "is-lagged" : statusClass(orders?.status))}>
              {orders?.openOrders == null ? UNAVAILABLE_LABEL : "Operational alert"}
            </span>
          </div>
          <div className={"nac-exec-kpi-value" + (orders?.openOrders == null ? " is-unavailable" : "")}>
            {formatCountMetric(orders?.openOrders)}
          </div>
          <div className="nac-exec-kpi-meta">
            <span>Excluded from Ex-VAT Net, orders, and covers</span>
          </div>
        </button>
      </div>

      {/* Trends & Top Performers */}
      <div className="nac-exec-two-col">
        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <div>
              <h3 className="nac-exec-panel-title">Daily Ex-VAT Net &amp; Covers ({days === 7 ? "7" : "14"}D)</h3>
              <p className="nac-exec-panel-sub">
                Completed <code>commerce_orders</code> · {orders?.earliestDate || "—"} to {orders?.latestDate || "—"}
              </p>
            </div>
            <button type="button" className="nac-exec-pill-btn" onClick={() => openEvidence("orders")}>
              Inspect days
            </button>
          </div>
          <DailySalesBarChart series={trendSeries} />
        </div>

        <div className="nac-exec-panel">
          <div className="nac-exec-panel-head">
            <div>
              <h3 className="nac-exec-panel-title">Connected Leaders</h3>
              <p className="nac-exec-panel-sub">Live Foodics normalized observations</p>
            </div>
            <div className="nac-exec-tab-switch">
              <button
                type="button"
                className={"nac-exec-tab-btn" + (rankTab === "menu" ? " is-active" : "")}
                onClick={() => setRankTab("menu")}
              >
                Menu
              </button>
              <button
                type="button"
                className={"nac-exec-tab-btn" + (rankTab === "staff" ? " is-active" : "")}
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
              <p className="nac-exec-panel-sub">Menu engineering: {UNAVAILABLE_LABEL}</p>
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
            <p className="nac-exec-panel-sub">Staff creator sales: {UNAVAILABLE_LABEL}</p>
          )}
        </div>
      </div>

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
          <p>Item opens: {formatCountMetric(rollup?.itemOpens)}</p>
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

      {/* Actionable Insights Strip */}
      {snapshot?.insights?.length ? (
        <div>
          <div className="nac-exec-panel-head" style={{ marginBottom: 10 }}>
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
        </div>
      ) : null}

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
    </section>
  );
}

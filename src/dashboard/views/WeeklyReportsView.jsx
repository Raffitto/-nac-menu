import React, { useMemo, useState } from "react";
import PrintPreview from "../print/PrintPreview";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import useWeeklyReporting from "../hooks/useWeeklyReporting";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import {
  applyV3WastageToSnapshot,
  formatMinorSar,
  latestCompletedWeekEnding,
} from "../services/weeklyReportingService";
import { parseV3WastageWorkbook } from "../services/v3WastageWorkbookParser";
import SalesBasisPills from "../components/SalesBasisPills";
import DataStateBadge from "../components/DataStateBadge";
import {
  BAR_WORKBOOK_FILENAME,
  BOH_WORKBOOK_FILENAME,
  barWeeklyPrintJob,
  bohWeeklyPrintJob,
  buildBarWeeklyWorkbook,
  buildBohWeeklyWorkbook,
  buildWeeklyManagementWorkbook,
  departmentalPrintJob,
  downloadPhase1Workbook,
  weeklyManagementPrintJob,
} from "../services/phase1ExportService";
import "../styles/print-center.css";
import "../styles/phase1-reporting.css";

function metricDisplay(metric, field, { money = false } = {}) {
  if (!metric) return UNAVAILABLE_LABEL;
  const value = metric[field];
  if (value === null || value === undefined) return metric.incompleteLabel || UNAVAILABLE_LABEL;
  return money ? formatMinorSar(value) : String(value);
}

export default function WeeklyReportsView({ branchId = "khobar" }) {
  const rbac = useRbac();
  const branches = allowedBranchIds(rbac?.profile);
  const [branch, setBranch] = useState(branchId || "khobar");
  const [weekEnding, setWeekEnding] = useState(() => latestCompletedWeekEnding());
  const [printJob, setPrintJob] = useState(null);
  const [exportStatus, setExportStatus] = useState("");
  const [v3Status, setV3Status] = useState("");
  const [v3Snapshot, setV3Snapshot] = useState(null);
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId: branch,
    weekEnding,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  const activeSnapshot = v3Snapshot || snapshot;
  const week = activeSnapshot?.commercial?.week;
  const deptIds = useMemo(() => ["gm", "foh", "reception", "boh", "bar"], []);

  async function exportWeekly() {
    if (!activeSnapshot) return;
    setExportStatus("Preparing Excel…");
    try {
      const buffer = await buildWeeklyManagementWorkbook(activeSnapshot);
      await downloadPhase1Workbook(buffer, "NAC-Weekly-Management-" + activeSnapshot.weekEnding + ".xlsx");
      setExportStatus("Weekly Management workbook downloaded.");
    } catch {
      setExportStatus("Excel export failed.");
    }
  }

  async function exportBoh() {
    if (!activeSnapshot) return;
    setExportStatus("Preparing BOH workbook…");
    try {
      const buffer = await buildBohWeeklyWorkbook(activeSnapshot);
      await downloadPhase1Workbook(buffer, BOH_WORKBOOK_FILENAME);
      setExportStatus("BOH Weekly Report downloaded.");
    } catch {
      setExportStatus("BOH Excel export failed.");
    }
  }

  async function exportBar() {
    if (!activeSnapshot) return;
    setExportStatus("Preparing Bar workbook…");
    try {
      const buffer = await buildBarWeeklyWorkbook(activeSnapshot);
      await downloadPhase1Workbook(buffer, BAR_WORKBOOK_FILENAME);
      setExportStatus("Bar Weekly Report downloaded.");
    } catch {
      setExportStatus("Bar Excel export failed.");
    }
  }

  async function exportBoth() {
    if (!activeSnapshot) return;
    setExportStatus("Preparing BOH and Bar workbooks…");
    try {
      const boh = await buildBohWeeklyWorkbook(activeSnapshot);
      const bar = await buildBarWeeklyWorkbook(activeSnapshot);
      await downloadPhase1Workbook(boh, BOH_WORKBOOK_FILENAME);
      await downloadPhase1Workbook(bar, BAR_WORKBOOK_FILENAME);
      setExportStatus("BOH and Bar weekly workbooks downloaded.");
    } catch {
      setExportStatus("Department workbook export failed.");
    }
  }

  return (
    <section className="nac-p1-report" data-testid="weekly-reports-view" aria-label="Weekly Management Reports">
      <header className="nac-p1-header">
        <div>
          <p className="nac-p1-kicker">NAC Hospitality OS · Weekly reporting</p>
          <h1>Weekly Management & Departmental Reports</h1>
          <SalesBasisPills />
          <p className="nac-p1-muted">
            Sunday–Saturday draft snapshot. Missing coverage displays as Unavailable, never 0. publishAllowed=false.
          </p>
        </div>
        <div className="nac-p1-controls">
          <label>
            Branch
            <select className="nac-p1-input" value={branch} onChange={(e) => setBranch(e.target.value)} data-testid="weekly-branch-select">
              {(branches.length ? branches : ["khobar"]).map((id) => (
                <option key={id} value={id}>{id}</option>
              ))}
            </select>
          </label>
          <label>
            Week ending (Saturday)
            <input
              className="nac-p1-input"
              type="date"
              value={weekEnding}
              onChange={(e) => setWeekEnding(e.target.value)}
              data-testid="weekly-week-ending"
            />
          </label>
          <button type="button" className="nac-pc-btn" onClick={reload} data-testid="weekly-refresh-btn">
            Refresh Weekly Snapshot
          </button>
        </div>
      </header>

      {loading ? <p className="nac-p1-muted">Loading weekly snapshot…</p> : null}
      {error ? <p className="nac-p1-card" role="alert">{error}</p> : null}

      {activeSnapshot ? (
        <>
          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(weeklyManagementPrintJob(activeSnapshot))}>Print / PDF Weekly Management</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportWeekly}>Export Excel (.xlsx)</button>
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(bohWeeklyPrintJob(activeSnapshot))}>Print / PDF BOH Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBoh}>Download BOH Excel</button>
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(barWeeklyPrintJob(activeSnapshot))}>Print / PDF Bar Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBar}>Download Bar Excel</button>
            <button type="button" className="nac-pc-btn" onClick={exportBoth}>Generate Both Workbooks (BOH + Bar)</button>
          </div>
          {exportStatus ? <p className="nac-p1-muted" role="status">{exportStatus}</p> : null}

          <div className="nac-p1-grid">
            <article className="nac-p1-card">
              <h3>Selected Week</h3>
              <p>{activeSnapshot.weekStart} to {activeSnapshot.weekEnding}</p>
              <p>Ex-VAT Net Sales: {metricDisplay(week, "netSalesMinor", { money: true })}</p>
              <p>VAT-Inclusive Gross: {metricDisplay(week, "grossSalesMinor", { money: true })}</p>
              <p>15% VAT: {metricDisplay(week, "vatMinor", { money: true })}</p>
              <p>Open orders excluded: {week?.openOrders == null ? UNAVAILABLE_LABEL : week.openOrders}</p>
              <p>Coverage: {week?.coverage?.label || UNAVAILABLE_LABEL}</p>
            </article>
            <article className="nac-p1-card">
              <h3>Weighted averages</h3>
              <p>Avg/Guest: {formatMinorSar(week?.avgGuestMinor)}</p>
              <p>Avg/Check: {formatMinorSar(week?.avgCheckMinor)}</p>
            </article>
            <article className="nac-p1-card">
              <h3>MTD / YTD / LY</h3>
              <p>MTD: {metricDisplay(activeSnapshot.commercial.mtd, "netSalesMinor", { money: true })}</p>
              <p>YTD: {metricDisplay(activeSnapshot.commercial.ytd, "netSalesMinor", { money: true })}</p>
              <p>LY YTD: {metricDisplay(activeSnapshot.commercial.lyYtd, "netSalesMinor", { money: true })}</p>
            </article>
            <article className="nac-p1-card">
              <h3>Budget Variance</h3>
              <p>{UNAVAILABLE_LABEL}</p>
              <p className="nac-p1-muted">Finance-approved daily budget schedule not connected.</p>
            </article>
          </div>

          {week?.partial ? (
            <p className="nac-p1-muted">
              Partial covered sum only: {formatMinorSar(week.partial.netSalesMinor)} · {week.partial.label}
            </p>
          ) : null}

          <article className="nac-p1-card nac-p1-section">
            <h2>Departmental packs</h2>
            <p className="nac-p1-muted">{activeSnapshot.departmental.notice}</p>
            <div className="nac-p1-actions">
              {deptIds.map((id) => (
                <button key={id} type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(departmentalPrintJob(activeSnapshot, id))}>
                  Print {activeSnapshot.departmental[id].title}
                </button>
              ))}
            </div>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>John's Weekly Department Workbooks</h2>
            <p>Week Start: Sunday · {activeSnapshot.stock.weekStart} · previous completed Sunday–Saturday period</p>
            <p>{activeSnapshot.stock.coverageLabel}</p>
            <p>BOH sheets: 6 · Bar sheets: 5 · Unmapped departments stay in exceptions.</p>
            <DataStateBadge state={activeSnapshot.stock.source === "v3_wastage_workbook" ? "live" : "stale"} lastUpdated="2026-09-30" />
            <div className="nac-v3-dropzone">
              <label className="nac-file-picker">
                <span className="nac-pc-btn nac-pc-btn--secondary">Load v3 Operational Wastage Workbook (read-only)</span>
                <input
                  type="file"
                  accept=".xlsx"
                  data-testid="v3-wastage-workbook-input"
                  onChange={async (event) => {
                    const file = event.target.files && event.target.files[0];
                    if (!file || !snapshot) return;
                    setV3Status("Reading v3 workbook…");
                    try {
                      const parsed = await parseV3WastageWorkbook(await file.arrayBuffer());
                      if (!parsed.ok) {
                        setV3Status(parsed.error || "Unable to parse v3 workbook.");
                        return;
                      }
                      setV3Snapshot(applyV3WastageToSnapshot(snapshot, parsed));
                      setV3Status(parsed.records.length + " DAILY ENTRY rows mapped into John's BOH and Bar workbooks. Live stock remains inactive.");
                    } catch {
                      setV3Status("v3 workbook parse failed.");
                    }
                  }}
                />
              </label>
              {v3Status ? <p className="nac-p1-muted" role="status">{v3Status}</p> : null}
            </div>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Unmapped / external feeds</h2>
            <ul>
              {activeSnapshot.unmappedFeeds.map((feed) => (
                <li key={feed.id}>{feed.label}: {feed.status}</li>
              ))}
            </ul>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Exceptions</h2>
            {activeSnapshot.exceptions.length ? (
              <ul>
                {activeSnapshot.exceptions.map((ex, i) => (
                  <li key={i}>{ex.type}: {JSON.stringify(ex)}</li>
                ))}
              </ul>
            ) : (
              <p>No exceptions recorded.</p>
            )}
          </article>
        </>
      ) : null}

      {printJob ? <PrintPreview job={printJob} onClose={() => setPrintJob(null)} /> : null}
    </section>
  );
}

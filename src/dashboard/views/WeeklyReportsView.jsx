import React, { useMemo, useState } from "react";
import PrintPreview from "../print/PrintPreview";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import useWeeklyReporting from "../hooks/useWeeklyReporting";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import {
  formatMinorSar,
  latestCompletedWeekEnding,
} from "../services/weeklyReportingService";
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
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId: branch,
    weekEnding,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  const week = snapshot?.commercial?.week;
  const deptIds = useMemo(() => ["gm", "foh", "reception", "boh", "bar"], []);

  async function exportWeekly() {
    if (!snapshot) return;
    setExportStatus("Preparing Excel…");
    try {
      const buffer = await buildWeeklyManagementWorkbook(snapshot);
      await downloadPhase1Workbook(buffer, "NAC-Weekly-Management-" + snapshot.weekEnding + ".xlsx");
      setExportStatus("Weekly Management workbook downloaded.");
    } catch {
      setExportStatus("Excel export failed.");
    }
  }

  async function exportBoh() {
    if (!snapshot) return;
    setExportStatus("Preparing BOH workbook…");
    try {
      const buffer = await buildBohWeeklyWorkbook(snapshot);
      await downloadPhase1Workbook(buffer, BOH_WORKBOOK_FILENAME);
      setExportStatus("BOH Weekly Report downloaded.");
    } catch {
      setExportStatus("BOH Excel export failed.");
    }
  }

  async function exportBar() {
    if (!snapshot) return;
    setExportStatus("Preparing Bar workbook…");
    try {
      const buffer = await buildBarWeeklyWorkbook(snapshot);
      await downloadPhase1Workbook(buffer, BAR_WORKBOOK_FILENAME);
      setExportStatus("Bar Weekly Report downloaded.");
    } catch {
      setExportStatus("Bar Excel export failed.");
    }
  }

  async function exportBoth() {
    if (!snapshot) return;
    setExportStatus("Preparing BOH and Bar workbooks…");
    try {
      const boh = await buildBohWeeklyWorkbook(snapshot);
      const bar = await buildBarWeeklyWorkbook(snapshot);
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
          <p className="nac-p1-kicker">NAC Hospitality OS · Phase 1 reporting</p>
          <h1>Weekly Management & Departmental Reports</h1>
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

      {snapshot ? (
        <>
          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(weeklyManagementPrintJob(snapshot))}>Print / PDF Weekly Management</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportWeekly}>Export Excel (.xlsx)</button>
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(bohWeeklyPrintJob(snapshot))}>Print / PDF BOH Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBoh}>Download BOH Excel</button>
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(barWeeklyPrintJob(snapshot))}>Print / PDF Bar Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBar}>Download Bar Excel</button>
            <button type="button" className="nac-pc-btn" onClick={exportBoth}>Generate Both Workbooks (BOH + Bar)</button>
          </div>
          {exportStatus ? <p className="nac-p1-muted" role="status">{exportStatus}</p> : null}

          <div className="nac-p1-grid">
            <article className="nac-p1-card">
              <h3>Selected Week</h3>
              <p>{snapshot.weekStart} to {snapshot.weekEnding}</p>
              <p>Net Sales: {metricDisplay(week, "netSalesMinor", { money: true })}</p>
              <p>Coverage: {week?.coverage?.label || UNAVAILABLE_LABEL}</p>
            </article>
            <article className="nac-p1-card">
              <h3>Weighted averages</h3>
              <p>Avg/Guest: {formatMinorSar(week?.avgGuestMinor)}</p>
              <p>Avg/Check: {formatMinorSar(week?.avgCheckMinor)}</p>
            </article>
            <article className="nac-p1-card">
              <h3>MTD / YTD / LY</h3>
              <p>MTD: {metricDisplay(snapshot.commercial.mtd, "netSalesMinor", { money: true })}</p>
              <p>YTD: {metricDisplay(snapshot.commercial.ytd, "netSalesMinor", { money: true })}</p>
              <p>LY YTD: {metricDisplay(snapshot.commercial.lyYtd, "netSalesMinor", { money: true })}</p>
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
            <p className="nac-p1-muted">{snapshot.departmental.notice}</p>
            <div className="nac-p1-actions">
              {deptIds.map((id) => (
                <button key={id} type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(departmentalPrintJob(snapshot, id))}>
                  Print {snapshot.departmental[id].title}
                </button>
              ))}
            </div>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>John's Weekly Department Workbooks</h2>
            <p>Week Start: Sunday · {snapshot.stock.weekStart} · previous completed Sunday–Saturday period</p>
            <p>{snapshot.stock.coverageLabel}</p>
            <p>BOH sheets: 6 · Bar sheets: 5 · Unmapped departments stay in exceptions.</p>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Unmapped / external feeds</h2>
            <ul>
              {snapshot.unmappedFeeds.map((feed) => (
                <li key={feed.id}>{feed.label}: {feed.status}</li>
              ))}
            </ul>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Exceptions</h2>
            {snapshot.exceptions.length ? (
              <ul>
                {snapshot.exceptions.map((ex, i) => (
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

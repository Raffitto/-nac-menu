import React, { useEffect, useMemo, useRef, useState } from "react";
import PrintPreview from "../print/PrintPreview";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import useWeeklyReporting from "../hooks/useWeeklyReporting";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import {
  applyV3WastageToSnapshot,
  formatMinorSar,
  latestCompletedWeekEnding,
  sundayWeekStart,
} from "../services/weeklyReportingService";
import DataSourceCoverageSummary from "../components/DataSourceCoverageSummary";
import { useDriveSyncState } from "../hooks/useDriveSyncState";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import { parseV3WastageWorkbook } from "../services/v3WastageWorkbookParser";
import SalesBasisPills from "../components/SalesBasisPills";
import DataStateBadge from "../components/DataStateBadge";
import DriveReconnectButton from "../components/DriveReconnectButton";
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
  const weekStart = sundayWeekStart(weekEnding);
  const [deptStartDate, setDeptStartDate] = useState(weekStart);
  const [deptEndDate, setDeptEndDate] = useState(weekEnding);
  const [printJob, setPrintJob] = useState(null);
  const [exportStatus, setExportStatus] = useState("");
  const [v3Status, setV3Status] = useState("");
  const [v3Parsed, setV3Parsed] = useState(null);
  const [v3LoadedBranch, setV3LoadedBranch] = useState(null);
  const [v3Source, setV3Source] = useState(null);
  const v3ParseReqIdRef = useRef(0);
  const { coverage } = useOperationalCoverage({ branchId: branch, enabled: Boolean(rbac?.profile) });
  const { syncState } = useDriveSyncState({ enabled: Boolean(rbac?.profile) });
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId: branch,
    weekEnding,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  useEffect(() => {
    const onDriveOAuthComplete = () => {
      reload();
    };
    window.addEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
    return () => window.removeEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
  }, [reload]);

  useEffect(() => {
    setDeptStartDate(sundayWeekStart(weekEnding));
    setDeptEndDate(weekEnding);
  }, [weekEnding]);

  const v3Snapshot = useMemo(() => {
    if (!snapshot || !v3Parsed || v3LoadedBranch !== branch) return null;
    return applyV3WastageToSnapshot(snapshot, v3Parsed, { deptStartDate, deptEndDate });
  }, [snapshot, v3Parsed, v3LoadedBranch, branch, weekEnding, deptStartDate, deptEndDate]);

  useEffect(() => {
    if (v3Parsed && v3LoadedBranch && v3LoadedBranch !== branch) {
      setV3Parsed(null);
      setV3LoadedBranch(null);
      setV3Source(null);
      setV3Status("Loaded workbook was cleared because the branch changed.");
    }
  }, [branch, v3Parsed, v3LoadedBranch]);

  useEffect(() => {
    if (v3Source === "manual") return;
    if (snapshot?.v3Wastage?.ok && snapshot.branchId === branch) {
      setV3Parsed(snapshot.v3Wastage);
      setV3LoadedBranch(branch);
      setV3Source("synced");
      setV3Status(
        (snapshot.v3Wastage.records?.length || 0) + " synced v3 DAILY ENTRY rows loaded from Vault. Live stock remains inactive.",
      );
      return;
    }
    if (v3Source === "synced") {
      setV3Parsed(null);
      setV3LoadedBranch(null);
      setV3Source(null);
    }
  }, [snapshot, branch, v3Source]);

  const managementSnapshot = snapshot;
  const departmentalSnapshot = v3Snapshot || snapshot;
  const week = managementSnapshot?.commercial?.week;
  const deptIds = useMemo(() => ["gm", "foh", "reception", "boh", "bar"], []);

  async function exportWeekly() {
    if (!managementSnapshot) return;
    setExportStatus("Preparing Excel…");
    try {
      const buffer = await buildWeeklyManagementWorkbook(managementSnapshot);
      await downloadPhase1Workbook(buffer, "NAC-Weekly-Management-" + managementSnapshot.weekEnding + ".xlsx");
      setExportStatus("Weekly Management workbook downloaded.");
    } catch {
      setExportStatus("Excel export failed.");
    }
  }

  async function exportBoh() {
    if (!departmentalSnapshot) return;
    setExportStatus("Preparing BOH workbook…");
    try {
      const buffer = await buildBohWeeklyWorkbook(departmentalSnapshot);
      await downloadPhase1Workbook(buffer, BOH_WORKBOOK_FILENAME);
      setExportStatus("BOH Weekly Report downloaded.");
    } catch {
      setExportStatus("BOH Excel export failed.");
    }
  }

  async function exportBar() {
    if (!departmentalSnapshot) return;
    setExportStatus("Preparing Bar workbook…");
    try {
      const buffer = await buildBarWeeklyWorkbook(departmentalSnapshot);
      await downloadPhase1Workbook(buffer, BAR_WORKBOOK_FILENAME);
      setExportStatus("Bar Weekly Report downloaded.");
    } catch {
      setExportStatus("Bar Excel export failed.");
    }
  }

  async function exportBoth() {
    if (!departmentalSnapshot) return;
    setExportStatus("Preparing BOH and Bar workbooks…");
    try {
      const boh = await buildBohWeeklyWorkbook(departmentalSnapshot);
      const bar = await buildBarWeeklyWorkbook(departmentalSnapshot);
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
          <p>
            <span className="nac-status-pill">Draft Snapshot</span>{" "}
            <span className="nac-status-pill">Read-Only</span>
          </p>
          <p className="nac-p1-muted">
            Previous completed Sunday–Saturday management week is selected automatically. Departmental BOH and Bar workbooks default to the same Sunday–Saturday range.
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
          <label>
            Department start
            <input
              className="nac-p1-input"
              type="date"
              value={deptStartDate || ""}
              onChange={(e) => setDeptStartDate(e.target.value)}
              data-testid="dept-start-date"
            />
          </label>
          <label>
            Department end
            <input
              className="nac-p1-input"
              type="date"
              value={deptEndDate || ""}
              onChange={(e) => setDeptEndDate(e.target.value)}
              data-testid="dept-end-date"
            />
          </label>
          <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={reload} data-testid="weekly-refresh-btn">
            Refresh Weekly Snapshot
          </button>
        </div>
      </header>

      {loading ? <p className="nac-p1-muted">Loading weekly snapshot…</p> : null}
      {error ? <p className="nac-p1-card" role="alert">{error}</p> : null}

      {managementSnapshot ? (
        <>
          <div className="nac-p1-actions nac-p1-actions--primary">
            <button type="button" className="nac-pc-btn" onClick={exportBoth} data-testid="generate-both-workbooks">
              Generate BOH (6-sheet) and Bar (5-sheet) workbooks
            </button>
          </div>
          <p className="nac-p1-muted">
            Completeness: {week?.coverage?.label || UNAVAILABLE_LABEL}
            {managementSnapshot.exceptions?.length ? " · " + managementSnapshot.exceptions.length + " exceptions" : " · No management exceptions recorded"}
          </p>
          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(weeklyManagementPrintJob(managementSnapshot))}>Print / PDF Weekly Management</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportWeekly}>Export Excel (.xlsx)</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(bohWeeklyPrintJob(departmentalSnapshot))}>Print / PDF BOH Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBoh}>Download BOH Excel</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(barWeeklyPrintJob(departmentalSnapshot))}>Print / PDF Bar Weekly Report</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportBar}>Download Bar Excel</button>
          </div>
          {exportStatus ? <p className="nac-p1-muted" role="status">{exportStatus}</p> : null}

          <div className="nac-p1-grid">
            <article className="nac-p1-card">
              <h3>Selected Week</h3>
              <p>{managementSnapshot.weekStart} to {managementSnapshot.weekEnding}</p>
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
              <p>MTD: {metricDisplay(managementSnapshot.commercial.mtd, "netSalesMinor", { money: true })}</p>
              <p>YTD: {metricDisplay(managementSnapshot.commercial.ytd, "netSalesMinor", { money: true })}</p>
              <p>LY YTD: {metricDisplay(managementSnapshot.commercial.lyYtd, "netSalesMinor", { money: true })}</p>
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
            <p className="nac-p1-muted">{departmentalSnapshot.departmental.notice}</p>
            <div className="nac-p1-actions">
              {deptIds.map((id) => (
                <button key={id} type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={() => setPrintJob(departmentalPrintJob(departmentalSnapshot, id))}>
                  Print {departmentalSnapshot.departmental[id].title}
                </button>
              ))}
            </div>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>John's Weekly Department Workbooks</h2>
            <p>Department range: {deptStartDate} to {deptEndDate}</p>
            <p>{departmentalSnapshot.stock.coverageLabel}</p>
            <p>BOH sheets: 6 · Bar sheets: 5 · Unmapped departments stay in exceptions.</p>
            {v3Snapshot?.v3Binding ? (
              <p data-testid="v3-binding-status">
                Bound to {v3Snapshot.v3Binding.branchId} · {v3Snapshot.v3Binding.deptStartDate}–{v3Snapshot.v3Binding.deptEndDate} · {v3Snapshot.v3Binding.rowCount} rows
                {v3Snapshot.v3Binding.pendingExcludedCount ? " · " + v3Snapshot.v3Binding.pendingExcludedCount + " pending excluded" : ""}
                {v3Snapshot.v3Binding.unverifiedBlankStatusCount ? " · " + v3Snapshot.v3Binding.unverifiedBlankStatusCount + " blank status" : ""}
              </p>
            ) : null}
            <DataStateBadge state={departmentalSnapshot.stock.source === "v3_wastage_workbook" ? "live" : "stale"} lastUpdated="2026-09-30" />
            <p className="nac-p1-muted">
              Google Drive: {syncState.label}{syncState.reason ? " · " + syncState.reason : ""}.
              {v3Source === "synced"
                ? " Weekly Reports loaded the latest synced wastage_v3 dataset for this branch."
                : " No synced v3 dataset is available yet. You can still load a read-only workbook."}
            </p>
            <DriveReconnectButton />
            <DataSourceCoverageSummary branchId={branch} compact coverage={coverage} />
            <div className="nac-v3-dropzone">
              <label className="nac-file-picker">
                <span className="nac-pc-btn nac-pc-btn--secondary">
                  {v3Source === "synced" ? "Replace with a read-only v3 workbook" : "Load v3 Operational Wastage Workbook (read-only fallback)"}
                </span>
                <input
                  type="file"
                  accept=".xlsx"
                  data-testid="v3-wastage-workbook-input"
                  onChange={async (event) => {
                    const file = event.target.files && event.target.files[0];
                    if (!file || !snapshot) return;
                    const reqId = ++v3ParseReqIdRef.current;
                    setV3Status("Reading v3 workbook…");
                    try {
                      const buffer = typeof file.arrayBuffer === "function"
                        ? await file.arrayBuffer()
                        : await new Promise((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(reader.result);
                            reader.onerror = reject;
                            reader.readAsArrayBuffer(file);
                          });
                      const parsed = await parseV3WastageWorkbook(buffer);
                      if (reqId !== v3ParseReqIdRef.current) return;
                      if (!parsed.ok) {
                        setV3Status(parsed.error || "Unable to parse v3 workbook.");
                        return;
                      }
                      setV3Parsed(parsed);
                      setV3LoadedBranch(branch);
                      setV3Source("manual");
                      setV3Status(parsed.records.length + " DAILY ENTRY rows loaded. Live stock remains inactive.");
                    } catch {
                      if (reqId !== v3ParseReqIdRef.current) return;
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
              {managementSnapshot.unmappedFeeds.map((feed) => (
                <li key={feed.id}>{feed.label}: {feed.status}</li>
              ))}
            </ul>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Exceptions</h2>
            {departmentalSnapshot.exceptions.length ? (
              <ul>
                {departmentalSnapshot.exceptions.map((ex, i) => (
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

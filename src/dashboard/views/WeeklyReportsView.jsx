import React, { useEffect, useMemo, useRef, useState } from "react";
import PrintPreview from "../print/PrintPreview";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import { branchDashboardName } from "../config/branchDisplayConfig";
import useWeeklyReporting from "../hooks/useWeeklyReporting";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import {
  applyV3WastageToSnapshot,
  assertReportAccess,
  parseIsoDate,
  saturdayWeekEnding,
  formatMinorSar,
  defaultDepartmentWeek,
  latestCompletedWeekEnding,
  sundayWeekStart,
} from "../services/weeklyReportingService";
import { parseV3WastageWorkbook } from "../services/v3WastageWorkbookParser";
import SalesBasisPills from "../components/SalesBasisPills";
import DataStateBadge from "../components/DataStateBadge";
import EnterpriseDrawer from "../components/enterprise/EnterpriseDrawer";
import EnterpriseSkeleton from "../components/enterprise/EnterpriseSkeleton";
import EnterpriseKpiCard from "../components/enterprise/EnterpriseKpiCard";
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
import "../theme/enterpriseDesignSystem.css";
import "../styles/weekly-reports.css";

function metricDisplay(metric, field, { money = false } = {}) {
  if (!metric) return UNAVAILABLE_LABEL;
  const value = metric[field];
  if (value === null || value === undefined) return metric.incompleteLabel || UNAVAILABLE_LABEL;
  return money ? formatMinorSar(value) : String(value);
}

export default function WeeklyReportsView({ branchId = "khobar" }) {
  const rbac = useRbac();
  const branches = rbac?.profile?.authenticated ? allowedBranchIds(rbac.profile) : [];
  const permittedKey = branches.join(",");
  const [branch, setBranch] = useState(() => branches.includes(branchId) ? branchId : branches[0] || "");
  const maxWeek = latestCompletedWeekEnding();
  const [weekEnding, setWeekEnding] = useState(() => latestCompletedWeekEnding());
  const initialDepartmentWeek = defaultDepartmentWeek();
  const [deptStartDate, setDeptStartDate] = useState(() => sundayWeekStart(weekEnding) || initialDepartmentWeek.start);
  const [deptEndDate, setDeptEndDate] = useState(() => weekEnding || initialDepartmentWeek.end);
  const [printJob, setPrintJob] = useState(null);
  const [exportStatus, setExportStatus] = useState("");
  const [v3Status, setV3Status] = useState("");
  const [v3Parsed, setV3Parsed] = useState(null);
  const [v3LoadedBranch, setV3LoadedBranch] = useState(null);
  const [v3Source, setV3Source] = useState(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const v3ParseReqIdRef = useRef(0);
  const authorized = Boolean(branch && branches.includes(branch) && assertReportAccess({profile:rbac?.profile,branchId:branch}).ok);
  const scopeKey = [branch,weekEnding,deptStartDate,deptEndDate,rbac?.profile?.email || "",authorized].join("|");
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  const branchScopeKey = [branch,rbac?.profile?.email || "",authorized].join("|");
  const branchScopeRef = useRef(branchScopeKey);
  branchScopeRef.current = branchScopeKey;
  const validDepartmentRange = Boolean(parseIsoDate(deptStartDate) && parseIsoDate(deptEndDate) && deptStartDate <= deptEndDate);
  useEffect(() => {
    setBranch((current) => branches.includes(branchId) ? branchId : branches.includes(current) ? current : branches[0] || "");
  }, [branchId,permittedKey]);
  useEffect(() => {
    setPrintJob(null);
    setExportStatus("");
  }, [scopeKey]);
  useEffect(() => {
    v3ParseReqIdRef.current++;
    setV3Parsed(null);
    setV3LoadedBranch(null);
    setV3Source(null);
    setFallbackOpen(false);
    setV3Status("");
  }, [branchScopeKey]);
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId: branch,
    weekEnding,
    profile: rbac?.profile,
    enabled: authorized,
    progressive: true,
  });

  useEffect(() => {
    const onDriveOAuthComplete = () => {
      reload();
    };
    window.addEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
    return () => window.removeEventListener("nac:drive-oauth-complete", onDriveOAuthComplete);
  }, [reload]);

  useEffect(() => {
    const next = defaultDepartmentWeek();
    const end = weekEnding || next.end;
    const start = sundayWeekStart(end) || next.start;
    setDeptStartDate(start);
    setDeptEndDate(end);
  }, [weekEnding]);

  const v3Snapshot = useMemo(() => {
    if (!authorized || !snapshot || snapshot.pendingSources || !validDepartmentRange || !v3Parsed || v3LoadedBranch !== branch) return null;
    return applyV3WastageToSnapshot(snapshot, v3Parsed, { deptStartDate, deptEndDate });
  }, [authorized, snapshot, validDepartmentRange, v3Parsed, v3LoadedBranch, branch, weekEnding, deptStartDate, deptEndDate]);

  useEffect(() => {
    if (v3Parsed && v3LoadedBranch && v3LoadedBranch !== branch) {
      setV3Parsed(null);
      setV3LoadedBranch(null);
      setV3Source(null);
      setV3Status("Loaded workbook was cleared because the branch changed.");
    }
  }, [branch, v3Parsed, v3LoadedBranch]);

  useEffect(() => {
    if (!authorized || snapshot?.pendingSources || (v3Source === "manual" && v3LoadedBranch === branch)) return;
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
  }, [authorized, snapshot, branch, v3Source, v3LoadedBranch]);

  const managementSnapshot = authorized ? snapshot : null;
  const departmentalSnapshot = v3Snapshot || managementSnapshot;
  const canExportManagement = Boolean(managementSnapshot && !managementSnapshot.pendingSources);
  const canExportJohn = Boolean(canExportManagement && validDepartmentRange && v3Snapshot?.stock?.source === "v3_wastage_workbook" && v3Snapshot.stock.lastMappedEntryDate);
  const print = (job) => setPrintJob({scopeKey,job});
  const week = managementSnapshot?.commercial?.week;
  const deptIds = useMemo(() => ["gm", "foh", "reception", "boh", "bar"], []);

  async function exportWeekly() {
    if (!canExportManagement) return;
    const requestedScope = scopeRef.current;
    setExportStatus("Preparing Excel…");
    try {
      const buffer = await buildWeeklyManagementWorkbook(managementSnapshot);
      if (requestedScope !== scopeRef.current) return;
      await downloadPhase1Workbook(buffer, "NAC-" + branch + "-Weekly-Management-" + managementSnapshot.weekEnding + ".xlsx");
      setExportStatus("Weekly Management workbook downloaded.");
    } catch {
      setExportStatus("Excel export failed.");
    }
  }

  async function exportBoh() {
    if (!canExportJohn) return;
    const requestedScope = scopeRef.current;
    setExportStatus("Preparing BOH workbook…");
    try {
      const buffer = await buildBohWeeklyWorkbook(departmentalSnapshot);
      if (requestedScope !== scopeRef.current) return;
      await downloadPhase1Workbook(buffer, BOH_WORKBOOK_FILENAME);
      setExportStatus("BOH Weekly Report downloaded.");
    } catch {
      setExportStatus("BOH Excel export failed.");
    }
  }

  async function exportBar() {
    if (!canExportJohn) return;
    const requestedScope = scopeRef.current;
    setExportStatus("Preparing Bar workbook…");
    try {
      const buffer = await buildBarWeeklyWorkbook(departmentalSnapshot);
      if (requestedScope !== scopeRef.current) return;
      await downloadPhase1Workbook(buffer, BAR_WORKBOOK_FILENAME);
      setExportStatus("Bar Weekly Report downloaded.");
    } catch {
      setExportStatus("Bar Excel export failed.");
    }
  }

  async function exportBoth() {
    if (!canExportJohn) return;
    const requestedScope = scopeRef.current;
    setExportStatus("Preparing BOH and Bar workbooks…");
    try {
      const boh = await buildBohWeeklyWorkbook(departmentalSnapshot);
      const bar = await buildBarWeeklyWorkbook(departmentalSnapshot);
      if (requestedScope !== scopeRef.current) return;
      await downloadPhase1Workbook(boh, BOH_WORKBOOK_FILENAME);
      if (requestedScope !== scopeRef.current) return;
      await downloadPhase1Workbook(bar, BAR_WORKBOOK_FILENAME);
      setExportStatus("BOH and Bar weekly workbooks downloaded.");
    } catch {
      setExportStatus("Department workbook export failed.");
    }
  }

  return (
    <section className="nac-p1-report nac-weekly-reports" data-testid="weekly-reports-view" aria-label="Weekly Management Reports">
      <header className="nac-p1-header">
        <div>
          <p className="nac-p1-kicker">NAC Hospitality OS · Weekly reporting</p>
          <h1>Weekly Reports</h1>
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
            <select disabled={!branches.length} className="nac-p1-input" value={branch} onChange={(e) => setBranch(e.target.value)} data-testid="weekly-branch-select">
              {!branches.length && <option value="">No authorized branch</option>}
              {branches.map((id) => (
                <option key={id} value={id}>{branchDashboardName(id)}</option>
              ))}
            </select>
          </label>
          <label>
            Week ending (Saturday)
            <input
              className="nac-p1-input"
              type="date"
              value={weekEnding}
              max={maxWeek}
              onChange={(e) => {const selected=saturdayWeekEnding(e.target.value);if(selected)setWeekEnding(selected>maxWeek?maxWeek:selected)}}
              data-testid="weekly-week-ending"
            />
          </label>
          <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={reload} data-testid="weekly-refresh-btn">
            Refresh Weekly Snapshot
          </button>
        </div>
      </header>

      {loading && !managementSnapshot ? <EnterpriseSkeleton rows={4} label="Loading weekly snapshot" /> : null}
      {error ? <p className="nac-p1-card" role="alert">{error}</p> : null}

      {managementSnapshot?.pendingSources && <article className="nac-p1-card" role="status">
        <h3>Current revenue evidence loaded · remaining sources loading</h3>
        <p>Week net sales: {metricDisplay(week,"netSalesMinor",{money:true})}</p>
        <p>MTD net sales: {metricDisplay(managementSnapshot.commercial.mtd,"netSalesMinor",{money:true})}</p>
        <p className="nac-p1-muted">Exports open once the report snapshot finishes loading.</p>
      </article>}
      {managementSnapshot && !managementSnapshot.pendingSources ? (
        <>
          <div className="nac-ent-kpi-strip">
            <EnterpriseKpiCard
              label="Ex-VAT Net Sales"
              value={week?.netSalesMinor ?? null}
              displayValue={week?.netSalesMinor == null ? null : metricDisplay(week, "netSalesMinor", { money: true })}
              available={week?.netSalesMinor != null}
              partial={Boolean(week?.partial)}
            />
            <EnterpriseKpiCard label="Checks" value={week?.orders ?? null} available={week?.orders != null} />
            <EnterpriseKpiCard label="Guests" value={week?.guests ?? null} available={week?.guests != null} />
            <EnterpriseKpiCard label="Avg / Check" value={week?.avgCheckMinor ?? null} displayValue={week?.avgCheckMinor == null ? null : formatMinorSar(week.avgCheckMinor)} available={week?.avgCheckMinor != null} />

          </div>

          <div className="nac-weekly-evidence-grid">
            <article className="nac-p1-card">
              <h3>Selected Week</h3>
              <p>{managementSnapshot.weekStart} to {managementSnapshot.weekEnding}</p>
              <details><summary>VAT and gross audit</summary><SalesBasisPills /><p>VAT-inclusive gross: {metricDisplay(week,"grossSalesMinor",{money:true})}</p><p>15% VAT: {metricDisplay(week, "vatMinor", { money: true })}</p></details>
              <p>Open orders excluded: {week?.openOrders == null ? UNAVAILABLE_LABEL : week.openOrders}</p>
              <p>Coverage: {week?.coverage?.label || UNAVAILABLE_LABEL}</p>
            </article>
            <article className="nac-p1-card">
              <h3>Weighted averages</h3>
              <p>Avg/Guest: {formatMinorSar(week?.avgGuestMinor)}</p>
            </article>
            <article className="nac-p1-card">
              <h3>MTD / YTD / LY</h3>
              <p>MTD: {metricDisplay(managementSnapshot.commercial.mtd, "netSalesMinor", { money: true })}</p>
              <p>YTD: {metricDisplay(managementSnapshot.commercial.ytd, "netSalesMinor", { money: true })}</p>
              <p>LY YTD: {metricDisplay(managementSnapshot.commercial.lyYtd, "netSalesMinor", { money: true })}</p>
              {managementSnapshot.cashUpEvidence?.ytd?.coveredNetMinor != null && <details><summary>Cash-up archive · separate</summary>
                <p>Reported net covered sum: {formatMinorSar(managementSnapshot.cashUpEvidence.ytd.coveredNetMinor)}</p>
                <p className="nac-p1-muted">{managementSnapshot.cashUpEvidence.ytd.coverage.label}; {managementSnapshot.cashUpEvidence.ytd.conflicts.length} conflicting dates excluded. Not combined with completed-order sales.</p>
              </details>}
            </article>
          </div>

          {week?.partial ? (
            <p className="nac-p1-muted">
              Partial covered sum only: {formatMinorSar(week.partial.netSalesMinor)} · {week.partial.label}
            </p>
          ) : null}

          <div className="nac-ent-report-hub" data-testid="weekly-report-hub">
            <article className="nac-ent-surface nac-ent-report-card">
              <p className="nac-ent-kicker">Executive</p>
              <h2 className="nac-ent-title">Weekly Summary</h2>
              <p className="nac-ent-muted">Sunday–Saturday · {managementSnapshot.weekStart} to {managementSnapshot.weekEnding}</p>
              <div className="nac-ent-drill">
                <button type="button" className="nac-ent-btn" disabled={!canExportManagement} onClick={exportWeekly} data-testid="generate-executive-weekly">
                  Download executive summary (Excel)
                </button>
                <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!canExportManagement} onClick={() => print(weeklyManagementPrintJob(managementSnapshot))}>Print / PDF summary</button>
              </div>
            </article>
            <article className="nac-ent-surface nac-ent-report-card">
              <p className="nac-ent-kicker">Departments</p>
              <h2 className="nac-ent-title">John's BOH &amp; Bar workbooks</h2>
              <p className="nac-ent-muted">John's official 6-sheet BOH and 5-sheet Bar packs from wastage_v3 when synced.</p>
            <div className="nac-p1-controls nac-weekly-department-dates">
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
            </div>
            {!canExportJohn && <p role="status" className="nac-p1-muted">{!validDepartmentRange ? "Choose a valid start and end date." : "Official John exports require mapped V3 entries for the selected range. Load the synced or manual V3 workbook first; inventory movements are not substituted."}</p>}
            <p>{departmentalSnapshot.stock.coverageLabel}</p>
            {departmentalSnapshot.stock.lastMappedEntryDate && (
              <p className="nac-p1-muted">Mapped V3 entry date through {departmentalSnapshot.stock.lastMappedEntryDate}</p>
            )}
            {v3Snapshot?.v3Binding ? (
              <p data-testid="v3-binding-status">
                Bound to {v3Snapshot.v3Binding.branchId} · {v3Snapshot.v3Binding.deptStartDate}–{v3Snapshot.v3Binding.deptEndDate} · {v3Snapshot.v3Binding.rowCount} rows
                {v3Snapshot.v3Binding.pendingExcludedCount ? " · " + v3Snapshot.v3Binding.pendingExcludedCount + " pending excluded" : ""}
                {v3Snapshot.v3Binding.unverifiedBlankStatusCount ? " · " + v3Snapshot.v3Binding.unverifiedBlankStatusCount + " blank status" : ""}
              </p>
            ) : null}
            <DataStateBadge
              state={departmentalSnapshot.stock.source === "v3_wastage_workbook" && departmentalSnapshot.stock.lastMappedEntryDate ? "live" : "unavailable"}
              label={departmentalSnapshot.stock.lastMappedEntryDate ? "V3 entries mapped" : "No mapped V3 entries"}
            />
            <p className="nac-p1-muted">
              {v3Source === "synced"
                ? " Weekly Reports loaded the latest synced wastage_v3 dataset for this branch."
                : v3Source === "manual" ? " Manual V3 workbook loaded for this branch." : " No synced V3 dataset available. Manual upload is the read-only fallback."}
            </p>
            <button
              type="button"
              className="nac-ent-btn nac-ent-btn--secondary"
              onClick={() => setFallbackOpen(true)}
              data-testid="open-v3-fallback"
            >
              Manual workbook fallback
            </button>
            {v3Status ? <p className="nac-p1-muted" role="status">{v3Status}</p> : null}
              <div className="nac-ent-drill">
                <button type="button" className="nac-ent-btn" disabled={!canExportJohn} onClick={exportBoth} data-testid="generate-both-workbooks">
                  Download both workbooks
                </button>
                <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!canExportJohn} onClick={exportBoh}>BOH Excel</button>
                <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!canExportJohn} onClick={exportBar}>Bar Excel</button>
              </div>
          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!canExportJohn} onClick={() => print(bohWeeklyPrintJob(v3Snapshot))}>Print BOH / PDF</button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!canExportJohn} onClick={() => print(barWeeklyPrintJob(v3Snapshot))}>Print Bar / PDF</button>
          </div>

            </article>
          </div>
          <p className="nac-p1-muted">
            Completeness: {week?.coverage?.label || UNAVAILABLE_LABEL}
            {managementSnapshot.exceptions?.length ? " · " + managementSnapshot.exceptions.length + " exceptions" : " · No management exceptions recorded"}
          </p>
          {exportStatus ? <p className="nac-p1-muted" role="status">{exportStatus}</p> : null}

          <article className="nac-p1-card nac-p1-section">
            <h2>Published Google reputation</h2>
            <p>Rating: {managementSnapshot.reviews.googleRating ?? UNAVAILABLE_LABEL} · Total public reviews: {managementSnapshot.reviews.googleReviewCount ?? UNAVAILABLE_LABEL}</p>
            <p className="nac-p1-muted">
              {managementSnapshot.reviews.googleSnapshotDate
                ? "Stored snapshot as of " + managementSnapshot.reviews.googleSnapshotDate + " (not weekly review additions)."
                : "No verified stored snapshot on or before the selected week end."}
            </p>
            <details><summary>Reception &amp; menu activity</summary>
              <p>Menu QR sessions: {managementSnapshot.reception.qrScans ?? UNAVAILABLE_LABEL} · Item funnel sessions: {managementSnapshot.reception.menuOpens ?? UNAVAILABLE_LABEL}</p>
              <p className="nac-p1-muted">{managementSnapshot.reception.coverage?.label || UNAVAILABLE_LABEL} · {managementSnapshot.reception.reason || managementSnapshot.reception.basis}</p>
              <p>Staff-tracked review count (not QR redirects): {managementSnapshot.reviews.trackedStaffReviewCount ?? UNAVAILABLE_LABEL}</p>
            </details>
          </article>

          <details className="nac-p1-card nac-weekly-disclosure">
            <summary>Additional departmental print packs</summary>

            <p className="nac-p1-muted">{departmentalSnapshot.departmental.notice}</p>
            <div className="nac-p1-actions">
              {deptIds.map((id) => (
                <button key={id} type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={["boh","bar"].includes(id) && !canExportJohn} onClick={() => print(departmentalPrintJob(["boh","bar"].includes(id) ? v3Snapshot : managementSnapshot, id))}>
                  Print {departmentalSnapshot.departmental[id].title}
                </button>
              ))}
            </div>
          </details>

          <article className="nac-p1-card nac-p1-section">
            <details><summary>Unmapped / external feeds ({managementSnapshot.unmappedFeeds.length})</summary>
            <ul>
              {managementSnapshot.unmappedFeeds.map((feed) => (
                <li key={feed.id}>{feed.label}: {feed.status}</li>
              ))}
            </ul></details>
          </article>

          <article className="nac-p1-card nac-p1-section">
            <details><summary>Exceptions ({departmentalSnapshot.exceptions.length})</summary>
            {departmentalSnapshot.exceptions.length ? (
              <ul>
                {departmentalSnapshot.exceptions.map((ex, i) => (
                  <li key={i}>{ex.type}: {JSON.stringify(ex)}</li>
                ))}
              </ul>
            ) : (
              <p>No exceptions recorded.</p>
            )}</details>
          </article>
        </>
      ) : null}

      <EnterpriseDrawer
        open={fallbackOpen}
        onClose={() => setFallbackOpen(false)}
        title="Manual wastage workbook"
        kicker="Secondary fallback"
        testId="v3-fallback-drawer"
      >
        <p className="nac-ent-muted">
          Use this only when the connected wastage_v3 source is unavailable. Parsing stays read-only in the browser.
        </p>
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
                if (!file || !snapshot || snapshot.pendingSources || !authorized) return;
                const requestedBranchScope = branchScopeRef.current;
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
                  if (reqId !== v3ParseReqIdRef.current || requestedBranchScope !== branchScopeRef.current) return;
                  if (!parsed.ok) {
                    setV3Status(parsed.error || "Unable to parse v3 workbook.");
                    return;
                  }
                  setV3Parsed(parsed);
                  setV3LoadedBranch(branch);
                  setV3Source("manual");
                  setV3Status(parsed.records.length + " DAILY ENTRY rows loaded. Live stock remains inactive.");
                } catch {
                  if (reqId !== v3ParseReqIdRef.current || requestedBranchScope !== branchScopeRef.current) return;
                  setV3Status("v3 workbook parse failed.");
                }
              }}
            />
          </label>
          {v3Status ? <p className="nac-p1-muted" role="status">{v3Status}</p> : null}
        </div>
      </EnterpriseDrawer>

      {managementSnapshot && printJob?.scopeKey === scopeKey ? <PrintPreview job={printJob.job} onClose={() => setPrintJob(null)} /> : null}
    </section>
  );
}

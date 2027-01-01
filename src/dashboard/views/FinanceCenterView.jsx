import React, { useEffect, useMemo, useRef, useState } from "react";
import PrintPreview from "../print/PrintPreview";
import { useRbac } from "../context/RbacContext";
import useWeeklyReporting from "../hooks/useWeeklyReporting";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import {
  HISTORICAL_VARIANCE_NOTE,
  buildLiveFinanceDraft,
  buildReconciliationPanel,
  financeWeekRevenue,
  parseHistoricalPnlWorkbook,
} from "../services/financeCenterService";
import { assertReportAccess, formatMinorSar, latestCompletedWeekEnding, saturdayWeekEnding } from "../services/weeklyReportingService";
import {
  buildFinancePnlWorkbook,
  downloadPhase1Workbook,
  financePnlPrintJob,
} from "../services/phase1ExportService";
import SalesBasisPills from "../components/SalesBasisPills";
import { branchDashboardName } from "../config/branchDisplayConfig";
import EnterpriseSkeleton from "../components/enterprise/EnterpriseSkeleton";
import EnterpriseKpiCard from "../components/enterprise/EnterpriseKpiCard";
import "../styles/print-center.css";
import "../styles/phase1-reporting.css";
import "../theme/enterpriseDesignSystem.css";

export default function FinanceCenterView({ branchId = "khobar" }) {
  const rbac = useRbac();
  const [weekEnding, setWeekEnding] = useState(() => latestCompletedWeekEnding());
  const maxWeek = latestCompletedWeekEnding();
  const authorized = assertReportAccess({ profile: rbac?.profile, branchId }).ok;
  const scopeKey = [branchId, weekEnding, rbac?.profile?.email || rbac?.profile?.id || "", authorized].join("|");
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  const [expanded, setExpanded] = useState({});
  const [threshold, setThreshold] = useState("");
  const [printJob, setPrintJob] = useState(null);
  const [validator, setValidator] = useState(null);
  const [validatorError, setValidatorError] = useState("");
  useEffect(() => {
    setPrintJob(null);
    setValidator(null);
    setValidatorError("");
    setExpanded({});
  }, [scopeKey]);
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId,
    weekEnding,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  const financeDraft = useMemo(() => (authorized && snapshot ? buildLiveFinanceDraft(snapshot) : null), [snapshot, authorized]);
  const weekRevenue = useMemo(() => financeWeekRevenue(snapshot), [snapshot]);
  const recon = useMemo(() => {
    if (!snapshot) return null;
    return buildReconciliationPanel({
      rows: snapshot.reconciliation.rows,
      weekDates: snapshot.windows.week.dates,
      thresholdPct: threshold,
    });
  }, [snapshot, threshold]);

  const groups = useMemo(() => {
    if (!financeDraft) return [];
    const map = new Map();
    for (const line of financeDraft.lines) {
      if (!map.has(line.group)) map.set(line.group, []);
      map.get(line.group).push(line);
    }
    return [...map.entries()];
  }, [financeDraft]);

  async function onFile(event) {
    if (!authorized) return;
    const file = event.target.files?.[0];
    const requestedScope = scopeRef.current;
    setValidator(null);
    setValidatorError("");
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseHistoricalPnlWorkbook(buffer);
      if (requestedScope !== scopeRef.current) return;
      if (!parsed.ok) {
        setValidatorError(parsed.error || "Unable to parse workbook.");
        return;
      }
      setValidator(parsed);
    } catch {
      if (requestedScope === scopeRef.current) setValidatorError("Unable to parse the Income Statement locally.");
    }
  }

  async function exportPnl() {
    if (!authorized || !snapshot || !financeDraft) return;
    const requestedScope = scopeRef.current;
    const buffer = await buildFinancePnlWorkbook(snapshot, financeDraft, recon);
    if (requestedScope !== scopeRef.current) return;
    await downloadPhase1Workbook(buffer, "NAC-" + snapshot.branchId + "-PnL-" + snapshot.weekEnding + ".xlsx");
  }

  return (
    <section className="nac-p1-report" data-testid="finance-center-view" aria-label="Finance Center">
      <header className="nac-p1-header">
        <div>
          <p className="nac-p1-kicker">{branchDashboardName(branchId)} · Finance</p>
          <h1>Finance Center</h1>
          <p className="nac-p1-muted">
            Draft only. No ledger posting or period closing. Unmapped lines display as Unavailable.
            Connected revenue uses completed-order Ex-VAT Net Sales.
          </p>
        </div>
        <div className="nac-p1-actions">
          <label className="nac-p1-field">
            Week ending (Saturday)
            <input type="date" className="nac-p1-input" data-testid="finance-week-ending" max={maxWeek} value={weekEnding} onChange={(event) => {
              const selected = saturdayWeekEnding(event.target.value);
              if (selected) setWeekEnding(selected > maxWeek ? maxWeek : selected);
            }} />
          </label>
          <button type="button" className="nac-pc-btn nac-p1-refresh" onClick={reload}>Refresh</button>
        </div>
      </header>

      {loading && !financeDraft ? <EnterpriseSkeleton rows={4} label="Loading finance snapshot" /> : null}
      {error ? <p className="nac-p1-card" role="alert">{error}</p> : null}

      {financeDraft ? (
        <>
          <div className="nac-ent-kpi-strip" data-testid="finance-metric-strip">
            {financeDraft.connectedRevenuePeriods.map((period) => (
              <EnterpriseKpiCard key={period.key}
                label={period.label}
                value={period.netSalesMinor}
                displayValue={period.netSalesMinor == null ? null : formatMinorSar(period.netSalesMinor)}
                available={period.netSalesMinor != null}
                meta={period.coverageLabel}
                testId={"finance-revenue-" + period.key}
              />
            ))}
          </div>

          <article className="nac-p1-card" data-testid="supplementary-connected-revenue">
            <h3>Revenue evidence · {snapshot.weekStart} to {snapshot.weekEnding}</h3>
            <p className="nac-p1-muted">Completed-order net sales, excluding VAT. These are commercial figures, not posted P&amp;L actuals.</p>
            {financeDraft.connectedRevenuePeriods.filter((period) => period.netSalesMinor == null && period.partialMinor != null).map((period) => (
              <p key={period.key}><strong>{period.label}:</strong> partial covered sum {formatMinorSar(period.partialMinor)} · {period.partialLabel}</p>
            ))}
            <details>
              <summary>Weekly audit breakdown</summary>
              <SalesBasisPills />
              <p>VAT-inclusive sales: {formatMinorSar(weekRevenue.grossSalesMinor)} · VAT: {formatMinorSar(weekRevenue.vatMinor)} · Discounts: {formatMinorSar(weekRevenue.discountMinor)}</p>
              <p className="nac-p1-muted">{financeDraft.supplementaryConnectedRevenue.note}</p>
            </details>
          </article>

          <div className="nac-ent-coverage-grid" data-testid="finance-exceptions">
            <article className="nac-ent-exception">
              <strong>Budget schedule</strong>
              <p className="nac-ent-muted">Finance-approved daily budget is not connected.</p>
            </article>
            <article className="nac-ent-exception">
              <strong>Payroll, rent, OpEx</strong>
              <p className="nac-ent-muted">Accruals stay Unavailable until finance supplies the official inputs.</p>
            </article>
            <article className="nac-ent-exception">
              <strong>COGS and recipe cost</strong>
              <p className="nac-ent-muted">Unverified costing is excluded. Missing cost is never shown as zero.</p>
            </article>
          </div>

          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob({ scopeKey, job: financePnlPrintJob(snapshot, financeDraft, recon) })}>
              Print / PDF P&amp;L
            </button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportPnl}>Export Excel (.xlsx)</button>
          </div>

          <article className="nac-p1-card nac-p1-section">
            <h2>{branchId === "khobar" ? "Official Khobar P&L groups" : "P&L draft · Khobar template"}</h2>
            {groups.map(([group, lines]) => {
              const total = lines.find((l) => l.kind !== "line") || lines[lines.length - 1];
              const open = Boolean(expanded[group]);
              return (
                <div key={group}>
                  <button
                    type="button"
                    className="nac-p1-group-toggle"
                    aria-expanded={open}
                    onClick={() => setExpanded((prev) => ({ ...prev, [group]: !prev[group] }))}
                  >
                    {group} · {total.label} · {total.displayActual}
                  </button>
                  {open ? (
                    <div className="nac-p1-table-wrap">
                      <table className="nac-p1-table">
                        <thead>
                          <tr>
                            <th>Row</th>
                            <th>Label</th>
                            <th>Sign</th>
                            <th>MTD Actual</th>
                            <th>MTD Budget</th>
                            <th>YTD Actual</th>
                            <th>YTD Budget</th>
                            <th>Prior Year</th>
                            <th>Mapping</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((line) => (
                            <tr key={line.row}>
                              <td>{line.row}</td>
                              <td>{line.label}</td>
                              <td>{line.signConvention}</td>
                              <td>{line.displayActual}</td>
                              <td>{UNAVAILABLE_LABEL}</td>
                              <td>{UNAVAILABLE_LABEL}</td>
                              <td>{UNAVAILABLE_LABEL}</td>
                              <td>{UNAVAILABLE_LABEL}</td>
                              <td>{line.mappingStatus}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Cash-Up vs Foodics Reconciliation</h2>
            <p className="nac-p1-muted">{HISTORICAL_VARIANCE_NOTE}</p>
            <label className="nac-p1-field">
              Owner threshold % (blank = informational)
              <input
                className="nac-p1-input"
                type="number"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                placeholder="Leave blank"
                data-testid="recon-threshold-input"
              />
            </label>
            {recon ? (
              <div>
                <p>Covered days: {recon.coveredDays}/{recon.expectedDays}</p>
                <p>Signed delta: {recon.signedDeltaMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(recon.signedDeltaMinor)}</p>
                <p>Abs variance: {recon.absVariancePct == null ? UNAVAILABLE_LABEL : recon.absVariancePct.toFixed(3) + "%"}</p>
                <p>Status: {recon.status}</p>
                <p className="nac-p1-muted">Current comparison uses post-discount Ex-VAT. Stored Foodics sales remain the historical audit figure.</p>
              </div>
            ) : null}
            {(snapshot.reconciliation?.rows || []).some((row) => row.audit_note) ? (
              <div className="nac-p1-card" data-testid="finance-recon-audit-history">
                <h3>Audit history</h3>
                {(snapshot.reconciliation.rows || []).filter((row) => row.audit_note).map((row) => (
                  <p key={row.business_date}>{row.business_date}: {row.audit_note}</p>
                ))}
              </div>
            ) : null}
          </article>

          <article className="nac-p1-card nac-p1-section">
            <h2>Historical Income Statement validator</h2>
            <p className="nac-p1-muted">Parsed locally in the browser. Nothing is uploaded or stored.</p>
            <label className="nac-file-picker">
              <span className="nac-pc-btn nac-pc-btn--secondary">Choose P&amp;L workbook</span>
              <input type="file" accept=".xlsx" onChange={onFile} data-testid="pnl-validator-file" />
            </label>
            {validatorError ? <p role="alert">{validatorError}</p> : null}
            {validator ? (
              <div>
                <p>
                  Subtotal checks: {validator.verification.passed}/{validator.verification.checkCount} within tolerance.
                  Reported totals are preserved.
                </p>
                <div className="nac-p1-table-wrap">
                  <table className="nac-p1-table">
                    <thead>
                      <tr>
                        <th>Column</th>
                        <th>Row</th>
                        <th>Reported</th>
                        <th>Recomputed</th>
                        <th>OK</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validator.verification.checks.slice(0, 56).map((check, i) => (
                        <tr key={i}>
                          <td>{check.column}</td>
                          <td>{check.row}</td>
                          <td>{check.reportedMinor == null ? UNAVAILABLE_LABEL : check.reportedMinor}</td>
                          <td>{check.recomputedMinor == null ? UNAVAILABLE_LABEL : check.recomputedMinor}</td>
                          <td>{check.ok ? "Yes" : "Exception"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </article>
        </>
      ) : null}

      {snapshot && authorized && printJob?.scopeKey === scopeKey ? <PrintPreview job={printJob.job} onClose={() => setPrintJob(null)} /> : null}
    </section>
  );
}

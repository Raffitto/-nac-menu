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
import "../styles/finance-center.css";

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
    progressive: true,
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
    if (!authorized || !snapshot || !financeDraft || snapshot.pendingSources) return;
    const requestedScope = scopeRef.current;
    const buffer = await buildFinancePnlWorkbook(snapshot, financeDraft, recon);
    if (requestedScope !== scopeRef.current) return;
    await downloadPhase1Workbook(buffer, "NAC-" + snapshot.branchId + "-PnL-" + snapshot.weekEnding + ".xlsx");
  }

  return (
    <section className="nac-p1-report nac-finance-center" data-testid="finance-center-view" aria-label="Finance Center">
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
                label={({week:"Week net sales",mtd:"MTD net sales",ytd:"YTD net sales",lyMtd:"Prior-year MTD net"})[period.key] || period.label}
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
              <p key={period.key}><strong>{period.label}:</strong> {formatMinorSar(period.partialMinor)} · {period.partialLabel}</p>
            ))}
            {snapshot.cashUpEvidence?.ytd?.coveredNetMinor != null && (
              <details className="nac-finance-threshold">
                <summary>Historical cash-up archive · {snapshot.cashUpEvidence.ytd.coverage.available}/{snapshot.cashUpEvidence.ytd.coverage.expected} YTD dates</summary>
                <p className="nac-p1-muted">{snapshot.cashUpEvidence.source}. This is never added to completed-order sales.</p>
                <p>YTD covered reported net: {formatMinorSar(snapshot.cashUpEvidence.ytd.coveredNetMinor)}</p>
                {snapshot.cashUpEvidence.mtd.coveredNetMinor != null && <p>MTD covered reported net: {formatMinorSar(snapshot.cashUpEvidence.mtd.coveredNetMinor)}</p>}
                {snapshot.cashUpEvidence.ytd.conflicts.length > 0 && <p className="nac-p1-muted">{snapshot.cashUpEvidence.ytd.conflicts.length} conflicting dates excluded.</p>}
              </details>
            )}
            <details>
              <summary>Weekly audit breakdown</summary>
              <SalesBasisPills />
              <p>VAT-inclusive sales: {formatMinorSar(weekRevenue.grossSalesMinor)} · VAT: {formatMinorSar(weekRevenue.vatMinor)} · Discounts: {formatMinorSar(weekRevenue.discountMinor)}</p>
              <p className="nac-p1-muted">{financeDraft.supplementaryConnectedRevenue.note}</p>
            </details>
          </article>

          {snapshot.pendingSources ? <p className="nac-p1-card" role="status">Current revenue evidence loaded. Loading remaining archive, reconciliation and P&amp;L sources…</p> : <>
          <article className="nac-p1-card nac-finance-reconciliation">
            <h2>Cash-Up vs Foodics reconciliation</h2>
            <p className="nac-p1-muted">{HISTORICAL_VARIANCE_NOTE}</p>
            {recon ? (
              <>
                <div className="nac-finance-recon-grid" data-testid="finance-reconciliation-summary">
                  <div><span>Covered days</span><strong>{recon.coveredDays}/{recon.expectedDays}</strong></div>
                  <div><span>Signed delta</span><strong>{recon.signedDeltaMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(recon.signedDeltaMinor)}</strong></div>
                  <div><span>Absolute variance</span><strong>{recon.absVariancePct == null ? UNAVAILABLE_LABEL : recon.absVariancePct.toFixed(3) + "%"}</strong></div>
                </div>
                <p className="nac-p1-muted">Status: {recon.status} · Current comparison uses post-discount Ex-VAT. Historical Foodics values are retained.</p>
              </>
            ) : null}
            <details className="nac-finance-threshold">
              <summary>Reconciliation threshold</summary>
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
            </details>
            {(snapshot.reconciliation?.rows || []).some((row) => row.audit_note) ? (
              <div className="nac-p1-card" data-testid="finance-recon-audit-history">
                <h3>Audit history</h3>
                {(snapshot.reconciliation.rows || []).filter((row) => row.audit_note).map((row) => (
                  <p key={row.business_date}>{row.business_date}: {row.audit_note}</p>
                ))}
              </div>
            ) : null}
          </article>

          <details className="nac-p1-card nac-finance-disclosure" data-testid="finance-exceptions">
            <summary>Finance inputs not connected <span>Budget · expenses · costing</span></summary>
            <ul className="nac-finance-gaps">
              <li><strong>Budget schedule:</strong> Finance-approved daily budget is not connected.</li>
              <li><strong>Payroll, rent and OpEx:</strong> official accruals are required.</li>
              <li><strong>COGS and recipe cost:</strong> unverified cost is excluded, not treated as zero.</li>
            </ul>
          </details>

          <div className="nac-p1-actions">
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob({ scopeKey, job: financePnlPrintJob(snapshot, financeDraft, recon) })}>
              Print / PDF P&amp;L
            </button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportPnl}>Export Excel (.xlsx)</button>
          </div>

          <details className="nac-p1-card nac-finance-disclosure" data-testid="finance-pnl-details">
            <summary>{branchId === "khobar" ? "Official Khobar P&L groups" : "P&L draft · Khobar template"} <span>128 lines · draft, Finance signoff pending</span></summary>
            <p className="nac-p1-muted">Expand a group to inspect the exact account structure. No unsupported P&L amounts are inferred.</p>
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
          </details>

          <details className="nac-p1-card nac-finance-disclosure" data-testid="finance-historical-validator">
            <summary>Historical Income Statement validator <span>Local workbook check</span></summary>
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
          </details>
          </>}
        </>
      ) : null}

      {snapshot && authorized && printJob?.scopeKey === scopeKey ? <PrintPreview job={printJob.job} onClose={() => setPrintJob(null)} /> : null}
    </section>
  );
}

import React, { useMemo, useState } from "react";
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
import { formatMinorSar, latestCompletedWeekEnding } from "../services/weeklyReportingService";
import {
  buildFinancePnlWorkbook,
  downloadPhase1Workbook,
  financePnlPrintJob,
} from "../services/phase1ExportService";
import SalesBasisPills from "../components/SalesBasisPills";
import DataSourceCoverageSummary from "../components/DataSourceCoverageSummary";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import "../styles/print-center.css";
import "../styles/phase1-reporting.css";
import "../theme/enterpriseDesignSystem.css";

export default function FinanceCenterView({ branchId = "khobar" }) {
  const rbac = useRbac();
  const [weekEnding] = useState(() => latestCompletedWeekEnding());
  const [expanded, setExpanded] = useState({});
  const [threshold, setThreshold] = useState("");
  const [printJob, setPrintJob] = useState(null);
  const [validator, setValidator] = useState(null);
  const [validatorError, setValidatorError] = useState("");
  const { coverage, loading: coverageLoading } = useOperationalCoverage({
    branchId,
    enabled: Boolean(rbac?.profile),
  });
  const { snapshot, loading, error, reload } = useWeeklyReporting({
    branchId,
    weekEnding,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  const financeDraft = useMemo(() => (snapshot ? buildLiveFinanceDraft(snapshot) : null), [snapshot]);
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
    const file = event.target.files?.[0];
    setValidator(null);
    setValidatorError("");
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseHistoricalPnlWorkbook(buffer);
      if (!parsed.ok) {
        setValidatorError(parsed.error || "Unable to parse workbook.");
        return;
      }
      setValidator(parsed);
    } catch {
      setValidatorError("Unable to parse the Income Statement locally.");
    }
  }

  async function exportPnl() {
    if (!snapshot || !financeDraft) return;
    const buffer = await buildFinancePnlWorkbook(snapshot, financeDraft, recon);
    await downloadPhase1Workbook(buffer, "NAC-Khobar-PnL-" + snapshot.weekEnding + ".xlsx");
  }

  return (
    <section className="nac-p1-report" data-testid="finance-center-view" aria-label="Finance Center">
      <header className="nac-p1-header">
        <div>
          <p className="nac-p1-kicker">NAC Hospitality OS · Finance Center</p>
          <h1>Official 128-line Income Statement</h1>
          <SalesBasisPills />
          <p className="nac-p1-muted">
            Draft only. No ledger posting or period closing. Unmapped lines display as Unavailable.
            Connected revenue uses completed-order Ex-VAT Net Sales.
          </p>
        </div>
        <button type="button" className="nac-pc-btn nac-p1-refresh" onClick={reload}>Refresh Weekly Snapshot</button>
      </header>

      {loading ? <p className="nac-p1-muted">Loading finance snapshot…</p> : null}
      {error ? <p className="nac-p1-card" role="alert">{error}</p> : null}

      {financeDraft ? (
        <>
          <div className="nac-ent-kpi-strip" data-testid="finance-metric-strip">
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">Revenue Ex-VAT</span>
              <span className={"nac-ent-kpi-value" + (weekRevenue.netSalesMinor == null ? " is-unavailable" : "")}>
                {weekRevenue.netSalesMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(weekRevenue.netSalesMinor)}
              </span>
            </article>
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">Gross</span>
              <span className={"nac-ent-kpi-value" + (weekRevenue.grossSalesMinor == null ? " is-unavailable" : "")}>
                {weekRevenue.grossSalesMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(weekRevenue.grossSalesMinor)}
              </span>
            </article>
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">VAT</span>
              <span className={"nac-ent-kpi-value" + (weekRevenue.vatMinor == null ? " is-unavailable" : "")}>
                {weekRevenue.vatMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(weekRevenue.vatMinor)}
              </span>
            </article>
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">Discounts</span>
              <span className={"nac-ent-kpi-value" + (weekRevenue.discountMinor == null ? " is-unavailable" : "")}>
                {weekRevenue.discountMinor == null ? UNAVAILABLE_LABEL : formatMinorSar(weekRevenue.discountMinor)}
              </span>
            </article>
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">Gross profit</span>
              <span className="nac-ent-kpi-value is-unavailable">{UNAVAILABLE_LABEL}</span>
            </article>
            <article className="nac-ent-kpi">
              <span className="nac-ent-kpi-label">EBITDA / Net profit</span>
              <span className="nac-ent-kpi-value is-unavailable">{UNAVAILABLE_LABEL}</span>
            </article>
          </div>

          <article className="nac-p1-card" data-testid="supplementary-connected-revenue">
            <h3>{financeDraft.supplementaryConnectedRevenue.label}</h3>
            <p>{financeDraft.supplementaryConnectedRevenue.display}</p>
            <p className="nac-p1-muted">{financeDraft.supplementaryConnectedRevenue.note}</p>
            <p>Actual vs budget: {UNAVAILABLE_LABEL}</p>
            <p>Prior period: {UNAVAILABLE_LABEL}</p>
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
            <button type="button" className="nac-pc-btn" onClick={() => setPrintJob(financePnlPrintJob(snapshot, financeDraft, recon))}>
              Print / PDF P&amp;L
            </button>
            <button type="button" className="nac-pc-btn nac-pc-btn--secondary" onClick={exportPnl}>Export Excel (.xlsx)</button>
          </div>

          <article className="nac-p1-card nac-p1-section">
            <h2>Official P&amp;L groups</h2>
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
              </div>
            ) : null}
          </article>

          <DataSourceCoverageSummary
            branchId={branchId}
            compact
            showReconnect={false}
            coverage={coverage}
            loading={coverageLoading}
          />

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

      {printJob ? <PrintPreview job={printJob} onClose={() => setPrintJob(null)} /> : null}
    </section>
  );
}

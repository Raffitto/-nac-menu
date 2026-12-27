import React from "react";
import DriveReconnectButton from "./DriveReconnectButton";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import { useDriveSyncState } from "../hooks/useDriveSyncState";

function stateClass(state) {
  if (state === "fresh") return "is-fresh";
  if (state === "stale") return "is-stale";
  if (state === "partial") return "is-partial";
  if (state === "unreconciled") return "is-unreconciled";
  return "is-unavailable";
}

export default function DataSourceCoverageSummary({
  branchId = "khobar",
  enabled = true,
  showReconnect = true,
  compact = false,
  stacked = false,
  coverage: coverageProp = undefined,
  loading: loadingProp = undefined,
  error: errorProp = undefined,
}) {
  const fetched = useOperationalCoverage({
    branchId,
    enabled: enabled && coverageProp === undefined,
  });
  const coverage = coverageProp !== undefined ? coverageProp : fetched.coverage;
  const loading = loadingProp !== undefined ? loadingProp : fetched.loading;
  const error = errorProp !== undefined ? errorProp : fetched.error;
  const { syncState } = useDriveSyncState({ enabled });
  const summary = coverage?.summary;

  return (
    <section className="nac-ent-coverage nac-ent-surface" data-testid="data-source-coverage" aria-label="Data source coverage and freshness">
      <header>
        <p className="nac-ent-kicker">Source coverage</p>
        <h3 className="nac-ent-title">Data Source Coverage &amp; Freshness</h3>
        <p className="nac-ent-muted">
          Connected and fresh, stale, partial, unreconciled, and unavailable feeds stay distinct. Missing numbers are never shown as zero.
        </p>
        <p className="nac-ent-muted" data-testid="drive-sync-state">
          Google Drive: {syncState.label}{syncState.reason ? " · " + syncState.reason : ""}
        </p>
      </header>

      {loading ? <p className="nac-ent-muted">Checking connected sources…</p> : null}
      {error ? <p role="alert">Coverage could not be loaded.</p> : null}

      {summary ? (
        <p className="nac-ent-muted" data-testid="coverage-summary-counts">
          {summary.fresh} fresh · {summary.stale} stale · {summary.unreconciled} unreconciled · {summary.unavailable} unavailable
        </p>
      ) : null}

      {coverage?.sources?.length ? (
        <div className={"nac-ent-coverage-grid" + (stacked ? " is-stacked" : "")}>
          {(compact ? coverage.sources.slice(0, 6) : coverage.sources).map((row) => (
            <article key={row.id} className="nac-ent-coverage-item">
              <strong>{row.domain}</strong>
              <div className={"nac-ent-state nac-ent-coverage-item__status " + stateClass(row.state)}>{row.label}</div>
              <span className="nac-ent-coverage-item__meta">{row.latestDate} · {row.coverage}</span>
              {compact ? null : <span className="nac-ent-coverage-item__note">{row.note}</span>}
            </article>
          ))}
        </div>
      ) : null}

      {showReconnect ? (
        <div className="nac-ent-drill">
          <DriveReconnectButton label="Reconnect Google Drive" />
        </div>
      ) : null}
    </section>
  );
}

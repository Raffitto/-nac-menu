import React from "react";
import { useLiveCommercialData } from "../hooks/useLiveCommercialData";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import {
  UNAVAILABLE_LABEL,
  formatCountMetric,
  formatSarMetric,
} from "../services/liveCommercialDataService";
import { navigateAdminView } from "../lib/adminNavigate";
import DataSourceCoverageSummary from "./DataSourceCoverageSummary";

function winnersAndLaggards(items) {
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return { winners: [], laggards: [] };
  const ranked = [...rows].sort((a, b) => (b.sales || 0) - (a.sales || 0));
  const winners = ranked.slice(0, Math.min(3, ranked.length));
  const winnerLabels = new Set(winners.map((row) => row.label));
  const laggards = ranked
    .slice(-Math.min(3, ranked.length))
    .reverse()
    .filter((row) => !winnerLabels.has(row.label));
  return { winners, laggards };
}

export default function IntelligenceEvidenceBoard({ branchId = "khobar" }) {
  const { snapshot, loading } = useLiveCommercialData({ branchId, days: 14, enabled: true });
  const { coverage } = useOperationalCoverage({ branchId, enabled: true });
  const menu = winnersAndLaggards(snapshot?.menuEngineering?.topItems);
  const leaders = snapshot?.creatorSales?.leaders || [];
  const rating = snapshot?.googleSnapshots?.rating;
  const reviewCount = snapshot?.googleSnapshots?.reviewCount;

  return (
    <section className="nac-ent-page" data-testid="intelligence-evidence-board" aria-label="Evidence-backed intelligence">
      <header>
        <p className="nac-ent-kicker">Intelligence</p>
        <h2 className="nac-ent-title">Evidence-backed operating picture</h2>
        <p className="nac-ent-muted">
          Insights cite connected Foodics, review, and vault sources. Ask NAC answers keep source, branch, period, and freshness when those fields exist.
        </p>
      </header>

      {loading ? <p className="nac-ent-muted">Loading connected evidence…</p> : null}

      <div className="nac-ent-coverage-grid">
        <article className="nac-ent-surface" style={{ padding: 14 }}>
          <h3>Menu engineering winners</h3>
          {menu.winners.length ? menu.winners.map((item) => (
            <p key={item.label}>{item.label} · {item.classification || "Unclassified"} · {formatSarMetric(item.sales)}</p>
          )) : <p className="nac-ent-muted">{UNAVAILABLE_LABEL}</p>}
        </article>
        <article className="nac-ent-surface" style={{ padding: 14 }}>
          <h3>Menu engineering laggards</h3>
          {menu.laggards.length ? menu.laggards.map((item) => (
            <p key={item.label}>{item.label} · {formatCountMetric(item.quantity)} sold</p>
          )) : <p className="nac-ent-muted">{UNAVAILABLE_LABEL}</p>}
        </article>
        <article className="nac-ent-surface" style={{ padding: 14 }}>
          <h3>Staff creator leaderboard</h3>
          {leaders.length ? leaders.slice(0, 3).map((row) => (
            <p key={row.label}>{row.label} · {formatSarMetric(row.netSales)}</p>
          )) : <p className="nac-ent-muted">{UNAVAILABLE_LABEL}</p>}
        </article>
        <article className="nac-ent-surface" style={{ padding: 14 }}>
          <h3>Review movement</h3>
          <p>Google rating: {rating == null ? UNAVAILABLE_LABEL : Number(rating).toFixed(2)}</p>
          <p>Published reviews: {reviewCount == null ? UNAVAILABLE_LABEL : formatCountMetric(reviewCount)}</p>
          <p className="nac-ent-muted">
            Snapshot {snapshot?.googleSnapshots?.latestDate || UNAVAILABLE_LABEL}
          </p>
        </article>
      </div>

      <div className="nac-ent-drill" style={{ margin: "12px 0" }}>
        <button type="button" className="nac-ent-btn" onClick={() => navigateAdminView("intelligence")}>
          Open Ask NAC
        </button>
        <button type="button" className="nac-ent-btn nac-ent-btn--secondary" onClick={() => navigateAdminView("reviews")}>
          Open Reviews
        </button>
      </div>

      <DataSourceCoverageSummary branchId={branchId} compact coverage={coverage} />
    </section>
  );
}

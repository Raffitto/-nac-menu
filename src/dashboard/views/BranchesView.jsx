import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Store, Crown } from "lucide-react";
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import {
  fetchBranchComparisonSafe,
  fetchReviewEventsSummary,
} from "../../lib/intelligenceQueryApi";
import { branchComparisonFromReviewSummary } from "../utils/reviewSummaryMap";
import { branchDisplayName, rangeToHours } from "../utils/rangeState";
import { normalizeBranchId, BRANCH_OPTIONS } from "../../platform/engines/branchIdentityEngine";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import { canFetchCrossBranchComparison, filterRowsByRbacProfile, resolveRbacQueryBranch } from "../../lib/rbacQueryScope";
import "../styles/platform-os.css";
import { useGooglePlaceMetrics } from "../hooks/useGooglePlaceMetrics";
import GoogleReputationBadge from "../components/GoogleReputationBadge";
import { fetchBranchCommercialComparison } from "../services/branchComparisonService";
import { BranchComparisonChart } from "../components/charts/EnterpriseCharts";
import { UNAVAILABLE_LABEL, formatSarMetric, formatCountMetric } from "../services/liveCommercialDataService";
import "../theme/enterpriseDesignSystem.css";

export default function BranchesView() {
  const filters = usePlatformFiltersOptional();
  const rbac = useRbac();
  const [rows, setRows] = useState([]);
  const [menuByBranch, setMenuByBranch] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadStatus, setLoadStatus] = useState("loading");
  const [loadError, setLoadError] = useState(null);
  const { loading: googleLoading, byBranch: googleByBranch } = useGooglePlaceMetrics(null);
  const [commercialComparison, setCommercialComparison] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchBranchCommercialComparison({ profile: rbac.profile, days: 7 }).then((result) => {
      if (!cancelled) setCommercialComparison(result);
    });
    return () => {
      cancelled = true;
    };
  }, [rbac.profile]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) {
      setLoading(false);
      setLoadStatus("unavailable");
      setLoadError("Supabase not configured");
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      setLoadStatus("loading");
      try {
        const hours = rangeToHours(filters?.selectedRange || "today");
        const branchFilter = resolveRbacQueryBranch(rbac.profile, null);
        const [reviewSummary, branchCmp] = await Promise.all([
          fetchReviewEventsSummary(supabase, { branch: branchFilter, hours }),
          canFetchCrossBranchComparison(rbac.profile)
            ? fetchBranchComparisonSafe(supabase, hours)
            : Promise.resolve({ data: [] }),
        ]);

        const menuStats = {};
        (branchCmp.data || []).forEach((row) => {
          const b = normalizeBranchId(row.branch_id);
          if (!b) return;
          menuStats[b] = {
            sessions: Number(row.sessions) || 0,
            events: Number(row.impressions) + Number(row.opens) || 0,
          };
        });

        if (!cancelled) {
          setRows(filterRowsByRbacProfile(rbac.profile, branchComparisonFromReviewSummary(reviewSummary)));
          setMenuByBranch(
            filterRowsByRbacProfile(
              rbac.profile,
              Object.entries(menuStats).map(([branch_id, stats]) => ({ branch_id, ...stats })),
            ).reduce((acc, row) => {
              acc[row.branch_id] = { sessions: row.sessions, events: row.events };
              return acc;
            }, {}),
          );
          if (branchCmp.partial) {
            setLoadStatus("stale");
            setLoadError(branchCmp.note || "Branch comparison returned partial data.");
          } else {
            setLoadStatus("success");
          }
        }
      } catch (err) {
        if (!cancelled) {
          // Failure ≠ empty network — keep prior paint if any; mark unavailable.
          setLoadStatus("unavailable");
          setLoadError(err?.message || "Branch comparison failed — not a verified zero.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filters?.selectedRange, rbac.profile]);

  const visibleBranches = BRANCH_OPTIONS.filter(
    (b) => allowedBranchIds(rbac.profile).includes(b.id),
  );

  const leader = [...rows].sort((a, b) => b.qr_scans - a.qr_scans)[0]?.branch_id;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="nac-platform-header">
        <p className="nac-platform-kicker">NAC Network</p>
        <h1>Branches</h1>
        <p className="nac-platform-sub">Authorized branch performance snapshots</p>
      </header>

      <section className="nac-ent-page" data-testid="branch-commercial-comparison" aria-label="Permitted branch commercial comparison">
        <p className="nac-ent-kicker">Commercial comparison</p>
        <h2 className="nac-ent-title">Completed-order Ex-VAT by permitted branch</h2>
        {commercialComparison?.rows?.length ? (
          <>
            <BranchComparisonChart rows={commercialComparison.rows} />
            <div className="nac-ent-coverage-grid">
              {commercialComparison.rows.map((row) => (
                <article key={row.branchId} className="nac-ent-surface" style={{ padding: 14 }}>
                  <strong>{branchDisplayName(row.branchId)}</strong>
                  <p>Ex-VAT: {row.netSales == null ? UNAVAILABLE_LABEL : formatSarMetric(row.netSales, { decimals: 2 })}</p>
                  <p>Covers: {row.covers == null ? UNAVAILABLE_LABEL : formatCountMetric(row.covers)}</p>
                  <p className="nac-ent-muted">{row.latestDate || UNAVAILABLE_LABEL}</p>
                </article>
              ))}
            </div>
          </>
        ) : (
          <p className="nac-ent-muted">{commercialComparison?.reason || "Multi-branch comparison is unavailable for this role."}</p>
        )}
      </section>

      {loadError ? (
        <p className="nac-empty-state" role="alert" style={{ marginBottom: "1rem" }}>
          {loadStatus === "unavailable"
            ? loadError
            : loadError}
        </p>
      ) : null}

      {loading ? (
        <div className="nac-branch-battle-grid">
          {visibleBranches.map((b) => (
            <div key={b.id} className="nac-bi-skeleton" style={{ height: 160, borderRadius: 18 }} />
          ))}
        </div>
      ) : loadStatus === "unavailable" && rows.length === 0 ? (
        <p className="nac-empty-state">Branch metrics unavailable — retry. This is not a verified zero network.</p>
      ) : (
        <div className="nac-branch-battle-grid">
          {visibleBranches.map((b, i) => {
            const id = b.id;
            const rev = rows.find((r) => r.branch_id === id) || {};
            const menu = menuByBranch[id] || {};
            const isLeader = id === leader && rev.qr_scans > 0;
            const showZeros = loadStatus === "success" || loadStatus === "stale";
            return (
              <motion.div
                key={id}
                className={`nac-branch-battle-card ${isLeader ? "leader" : ""}`}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
              >
                {isLeader && <Crown size={18} className="nac-branch-crown" />}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: "0.5rem" }}>
                  <Store size={18} color="#d7bc8a" />
                  <h3 style={{ margin: 0, fontWeight: 500 }}>{branchDisplayName(id)}</h3>
                </div>
                <div className="nac-branch-google-rep">
                  <GoogleReputationBadge
                    metrics={googleByBranch[id]}
                    loading={googleLoading}
                    compact
                  />
                </div>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "rgba(249,249,247,0.5)" }}>
                  {showZeros && menu.sessions != null ? `${menu.sessions} menu sessions · ${menu.events} events` : "—"}
                </p>
                <div style={{ marginTop: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                  <div>
                    <p style={{ margin: 0, fontSize: "0.65rem", opacity: 0.5 }}>Review scans</p>
                    <p style={{ margin: 0, fontSize: "1.4rem", fontWeight: 500 }}>
                      {showZeros && rev.qr_scans != null ? rev.qr_scans : "—"}
                    </p>
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: "0.65rem", opacity: 0.5 }}>Conversion</p>
                    <p style={{ margin: 0, fontSize: "1.4rem", fontWeight: 500 }}>
                      {showZeros && rev.conversion_pct != null ? `${rev.conversion_pct}%` : "—"}
                    </p>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

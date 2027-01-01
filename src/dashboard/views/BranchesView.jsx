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
import useBranchReputation from "../hooks/useBranchReputation";
import GoogleReputationBadge from "../components/GoogleReputationBadge";
import { comparisonBranchIds, fetchBranchCommercialComparison } from "../services/branchComparisonService";
import { BranchComparisonChart } from "../components/charts/EnterpriseCharts";
import { UNAVAILABLE_LABEL, formatSarMetric, formatCountMetric } from "../services/liveCommercialDataService";
import { queryDeadline } from "../services/queryDeadline";
import { commercialDateWindow } from "../services/commercialDateScope";
import "../theme/enterpriseDesignSystem.css";

export default function BranchesView() {
  const filters = usePlatformFiltersOptional();
  const rbac = useRbac();
  const profileReady = Boolean(rbac.profile?.authenticated && !rbac.profile?.assignmentPending);
  const permittedIds = profileReady ? allowedBranchIds(rbac.profile) : [];
  const { byBranch: googleByBranch, loadingByBranch: googleLoadingByBranch } = useBranchReputation(permittedIds);
  const commercialIds = profileReady ? comparisonBranchIds(rbac.profile) : [];
  const accountScope = [rbac.profile?.email || "", rbac.profile?.role || "", permittedIds.join(",")].join("|");
  const comparisonWindow = commercialDateWindow("7");
  const comparisonEnd = comparisonWindow.endDate;
  const commercialScopeKey = accountScope + "|" + commercialIds.join(",") + "|" + comparisonEnd;
  const [commercialState, setCommercialState] = useState({ key: null, result: null });
  const commercialComparison = commercialState.key === commercialScopeKey ? commercialState.result : null;

  const selectedRange = filters?.selectedRange || "today";
  const activityScopeKey = accountScope + "|" + selectedRange;
  const [activityState, setActivityState] = useState({ key: null });
  const scopedActivity = activityState.key === activityScopeKey ? activityState : {};
  const rows = scopedActivity.rows || [];
  const menuByBranch = scopedActivity.menuByBranch || {};
  const reviewStatus = scopedActivity.reviewStatus || "loading";
  const menuStatus = scopedActivity.menuStatus || "loading";
  const loading = reviewStatus === "loading" || menuStatus === "loading";

  useEffect(() => {
    let cancelled = false;
    if (!profileReady) {
      setCommercialState({ key: commercialScopeKey, result: { rows: [], reason: "Sign in to view permitted commercial data." } });
      return undefined;
    }
    setCommercialState({ key: commercialScopeKey, result: null });
    fetchBranchCommercialComparison({ profile: rbac.profile, days: 7, endDate:comparisonEnd }).then(
      (result) => {
        if (!cancelled) setCommercialState({ key: commercialScopeKey, result });
      },
      () => {
        if (!cancelled) setCommercialState({
          key: commercialScopeKey,
          result: { rows: [], reason: "Commercial comparison unavailable — retry." },
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [rbac.profile, commercialScopeKey, comparisonEnd, profileReady]);

  useEffect(() => {
    let cancelled = false;
    if (!profileReady || !isSupabaseConfigured() || !supabase) {
      setActivityState({ key: activityScopeKey, reviewStatus: "unavailable", menuStatus: "unavailable" });
      return undefined;
    }
    setActivityState({ key: activityScopeKey, rows: [], menuByBranch: {}, reviewStatus: "loading", menuStatus: "loading" });
    const publish = (patch) => {
      if (!cancelled) setActivityState((previous) => previous.key === activityScopeKey ? { ...previous, ...patch } : previous);
    };
    const hours = rangeToHours(selectedRange);
    const branchFilter = resolveRbacQueryBranch(rbac.profile, null);
    // The two sources are independent. A timeout (including a Today-only
    // fallback for a broader period) must not erase or mislabel the other.
    queryDeadline(() => fetchReviewEventsSummary(supabase, { branch: branchFilter, hours }), 12000).then((summary) => {
      if (!summary || summary._partial) {
        publish({ rows: [], reviewStatus: "unavailable" });
        return;
      }
      publish({
        rows: filterRowsByRbacProfile(rbac.profile, branchComparisonFromReviewSummary(summary)),
        reviewStatus: "success",
      });
    }).catch(() => publish({ rows: [], reviewStatus: "unavailable" }));

    if (!canFetchCrossBranchComparison(rbac.profile)) {
      publish({ menuByBranch: {}, menuStatus: "unavailable" });
    } else {
      queryDeadline(() => fetchBranchComparisonSafe(supabase, hours), 10000).then((branchCmp) => {
        if (!branchCmp || branchCmp.partial) {
          publish({ menuByBranch: {}, menuStatus: "unavailable" });
          return;
        }
        const permittedRows = filterRowsByRbacProfile(rbac.profile, branchCmp.data || []);
        const menu = Object.fromEntries(permittedRows.flatMap((row) => {
          const id = normalizeBranchId(row.branch_id);
          if (!id) return [];
          const sessions = row.sessions == null ? null : Number(row.sessions);
          const impressions = row.impressions == null ? null : Number(row.impressions);
          const opens = row.opens == null ? null : Number(row.opens);
          return [[id, {
            sessions: Number.isFinite(sessions) ? sessions : null,
            events: Number.isFinite(impressions) && Number.isFinite(opens) ? impressions + opens : null,
          }]];
        }));
        publish({ menuByBranch: menu, menuStatus: "success" });
      }).catch(() => publish({ menuByBranch: {}, menuStatus: "unavailable" }));
    }
    return () => { cancelled = true; };
  }, [rbac.profile, selectedRange, activityScopeKey, profileReady]);

  const visibleBranches = BRANCH_OPTIONS.filter((b) => permittedIds.includes(b.id));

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
        <p className="nac-ent-muted">Same seven business dates through {comparisonEnd}. Incomplete branch sums are not ranked.</p>
        {commercialComparison?.rows?.length ? (
          <>
            {commercialComparison.reason && <p className="nac-ent-muted">{commercialComparison.reason}</p>}
            <BranchComparisonChart rows={commercialComparison.rows} />
            <div className="nac-ent-coverage-grid">
              {commercialComparison.rows.map((row) => (
                <article key={row.branchId} className="nac-ent-surface" style={{ padding: 14 }}>
                  <strong>{branchDisplayName(row.branchId)}</strong>
                  <p>{row.status === "partial" ? "Covered Ex-VAT" : "Ex-VAT"}: {row.netSales == null ? UNAVAILABLE_LABEL : formatSarMetric(row.netSales, { decimals: 2 })}</p>
                  {row.coverage && <p className="nac-ent-muted">{row.coverage.available}/{row.coverage.expected} dates covered</p>}
                  <p>Covers: {row.covers == null ? UNAVAILABLE_LABEL : formatCountMetric(row.covers)}</p>
                  <p className="nac-ent-muted">{row.latestDate || UNAVAILABLE_LABEL}</p>
                </article>
              ))}
            </div>
          </>
        ) : (
          <p className="nac-ent-muted">{commercialComparison?.reason || (commercialIds.length >= 2 ? "Loading commercial comparison…" : "Multi-branch comparison is unavailable for this role.")}</p>
        )}
      </section>

      {loading && <p className="nac-ent-muted" role="status">Loading review and menu activity…</p>}
      {reviewStatus === "unavailable" && (
        <p className="nac-ent-muted">Review activity unavailable for the selected period — retry.</p>
      )}
      {menuStatus === "unavailable" && (
        <p className="nac-ent-muted">Menu activity unavailable for the selected period.</p>
      )}
      <div className="nac-branch-battle-grid">
          {visibleBranches.map((b, i) => {
            const id = b.id;
            const rev = rows.find((r) => r.branch_id === id) || {};
            const menu = menuByBranch[id] || {};
            const isLeader = reviewStatus === "success" && id === leader && rev.qr_scans > 0;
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
                    loading={Boolean(googleLoadingByBranch[id] && googleByBranch[id]?.rating == null)}
                    compact
                  />

                </div>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "rgba(249,249,247,0.5)" }}>
                  {menuStatus === "success" && menu.sessions != null ? `${menu.sessions} menu sessions · ${menu.events ?? "—"} events` : "—"}
                </p>
                <div style={{ marginTop: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                  <div>
                    <p style={{ margin: 0, fontSize: "0.65rem", opacity: 0.5 }}>Review scans</p>
                    <p style={{ margin: 0, fontSize: "1.4rem", fontWeight: 500 }}>
                      {reviewStatus === "success" && rev.qr_scans != null ? rev.qr_scans : "—"}
                    </p>
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: "0.65rem", opacity: 0.5 }}>Conversion</p>
                    <p style={{ margin: 0, fontSize: "1.4rem", fontWeight: 500 }}>
                      {reviewStatus === "success" && rev.conversion_pct != null ? `${rev.conversion_pct}%` : "—"}
                    </p>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
    </motion.div>
  );
}

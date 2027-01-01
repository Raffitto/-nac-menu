import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Store, CircleCheck, CircleAlert, Clock3, ChartNoAxesCombined } from "lucide-react";
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import {
  fetchBranchComparisonSafe,
  fetchReviewEventsSummary,
} from "../../lib/intelligenceQueryApi";
import { branchComparisonFromReviewSummary } from "../utils/reviewSummaryMap";
import { branchDisplayName, rangeToHours, rangeExportLabel } from "../utils/rangeState";
import { normalizeBranchId, BRANCH_OPTIONS } from "../../platform/engines/branchIdentityEngine";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import { canFetchCrossBranchComparison, filterRowsByRbacProfile, resolveRbacQueryBranch } from "../../lib/rbacQueryScope";
import "../styles/platform-os.css";
import useBranchReputation from "../hooks/useBranchReputation";
import GoogleReputationBadge from "../components/GoogleReputationBadge";
import { comparisonBranchIds, fetchBranchCommercialComparison } from "../services/branchComparisonService";
import { UNAVAILABLE_LABEL, formatSarMetric, formatCountMetric } from "../services/liveCommercialDataService";
import { queryDeadline } from "../services/queryDeadline";
import { commercialDateWindow } from "../services/commercialDateScope";
import "../theme/enterpriseDesignSystem.css";
import "../styles/branch-performance.css";

function SourcePill({ status, label }) {
  const Icon = status === "live" || status === "success" ? CircleCheck : status === "loading" ? Clock3 : CircleAlert;
  return <span className={"nac-branch-source-pill is-" + status}><Icon size={13} aria-hidden="true" />{label}</span>;
}

function displayActivityMetric(status, value, percent = false) {
  if (status === "loading") return "Loading…";
  if (status !== "success" || value == null || value === "" || !Number.isFinite(Number(value))) return UNAVAILABLE_LABEL;
  return percent ? value + "%" : formatCountMetric(value);
}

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
  const comparisonStart = new Date(Date.parse(comparisonEnd + "T12:00:00Z") - (comparisonWindow.days - 1) * 86400000).toISOString().slice(0, 10);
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

  const commercialRows = commercialComparison?.rows || [];
  const fullResults = commercialRows.filter((row) => row.status === "live" && Number.isFinite(row.netSales));
  const bestCompleteNet = Math.max(0, ...fullResults.map((row) => row.netSales));
  const showRelativeSales = fullResults.length >= 2 && bestCompleteNet > 0 && fullResults.every((row) => row.netSales >= 0);

  return (
    <motion.div className="nac-branch-performance" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="nac-platform-header nac-branch-performance__hero">
        <div>
          <p className="nac-platform-kicker">NAC Network</p>
          <h1>Branches</h1>
          <p className="nac-platform-sub">Commercial performance, reputation and guest activity</p>
        </div>
        {profileReady && <span className="nac-branch-performance__scope"><Store size={16} aria-hidden="true" />{visibleBranches.length} permitted {visibleBranches.length === 1 ? "branch" : "branches"}</span>}
      </header>

      <section className="nac-branch-performance__section" data-testid="branch-commercial-comparison" aria-label="Permitted branch commercial comparison">
        <div className="nac-branch-performance__heading">
          <div>
            <p className="nac-ent-kicker">Commercial performance</p>
            <h2>Net sales · Ex-VAT</h2>
            <p className="nac-ent-muted">{comparisonStart} to {comparisonEnd} · Same seven business dates</p>
          </div>
          {commercialRows.length > 0 && <SourcePill status={fullResults.length === commercialRows.length ? "live" : commercialRows.some(row => row.netSales != null) ? "partial" : "unavailable"} label={fullResults.length + "/" + commercialRows.length + " complete"} />}
        </div>
        {commercialRows.length ? (
          <>
            <div className="nac-branch-performance__grid">
              {commercialRows.map((row) => (
                <article key={row.branchId} className="nac-branch-performance__card" aria-label={branchDisplayName(row.branchId) + " commercial performance"}>
                  <div className="nac-branch-performance__card-head">
                    <h3>{branchDisplayName(row.branchId)}</h3>
                    <SourcePill status={row.status === "live" && row.netSales != null ? "live" : row.status === "partial" && row.netSales != null ? "partial" : "unavailable"} label={row.status === "live" && row.netSales != null ? "Complete" : row.status === "partial" && row.netSales != null ? "Partial" : "Unavailable"} />
                  </div>
                  <p className="nac-branch-performance__caption">{row.status === "partial" ? "Covered net sales · Ex-VAT" : "Net sales · Ex-VAT"}</p>
                  <p className={"nac-branch-performance__net" + (row.netSales == null ? " is-unavailable" : "")}>{row.netSales == null ? UNAVAILABLE_LABEL : formatSarMetric(row.netSales, { decimals: 2 })}</p>
                  {showRelativeSales && (row.status === "live" && Number.isFinite(row.netSales) ? (
                    <div className="nac-branch-performance__relative" role="img" aria-label={"Net sales " + Math.round(row.netSales / bestCompleteNet * 100) + "% of highest complete branch"}>
                      <span style={{ width: (row.netSales / bestCompleteNet * 100) + "%" }} />
                    </div>
                  ) : <div className="nac-branch-performance__relative-spacer" aria-hidden="true" />)}
                  <dl className="nac-branch-performance__metrics">
                    <div><dt>Checks</dt><dd>{row.orderCount == null ? UNAVAILABLE_LABEL : formatCountMetric(row.orderCount)}</dd></div>
                    <div><dt>Avg per check · Ex-VAT</dt><dd>{row.avgTicket == null ? UNAVAILABLE_LABEL : formatSarMetric(row.avgTicket, { decimals: 2 })}</dd></div>
                  </dl>
                  <p className="nac-branch-performance__footnote">
                    {row.coverage ? row.coverage.available + "/" + row.coverage.expected + " dates covered" : "Coverage not verified"}
                    {row.latestDate && <> · Through {row.latestDate}</>}
                    {row.covers != null && <> · {formatCountMetric(row.covers)} covers</>}
                  </p>
                </article>
              ))}
            </div>
            {commercialComparison.reason && <p className="nac-branch-performance__notice"><CircleAlert size={16} aria-hidden="true" />{commercialComparison.reason}</p>}
            {showRelativeSales && <p className="nac-branch-performance__footnote"><ChartNoAxesCombined size={15} aria-hidden="true" /> Bars compare net sales relative to the highest complete branch. Partial periods are excluded.</p>}
          </>
        ) : (
          <p className="nac-branch-performance__notice" role="status">{commercialComparison?.reason || (commercialIds.length >= 2 ? "Loading commercial comparison…" : "Multi-branch comparison is unavailable for this role.")}</p>
        )}
      </section>

      <section className="nac-branch-performance__section" aria-label="Permitted branch guest activity">
        <div className="nac-branch-performance__heading">
          <div>
            <p className="nac-ent-kicker">Guest experience</p>
            <h2>Reputation &amp; activity</h2>
            <p className="nac-ent-muted">{rangeExportLabel(selectedRange)} activity · Google ratings use the latest available snapshot or live rating</p>
          </div>
          <div className="nac-branch-performance__source-list">
            <SourcePill status={reviewStatus} label={reviewStatus === "loading" ? "Review activity loading" : reviewStatus === "success" ? "Review activity available" : "Review activity unavailable"} />
            <SourcePill status={menuStatus} label={menuStatus === "loading" ? "Menu activity loading" : menuStatus === "success" ? "Menu activity available" : "Menu activity unavailable"} />
          </div>
        </div>
        <div className="nac-branch-performance__grid">
          {visibleBranches.map((b) => {
            const id = b.id;
            const rev = rows.find((r) => r.branch_id === id) || {};
            const menu = menuByBranch[id] || {};
            return (
              <article key={id} className="nac-branch-performance__card" aria-label={branchDisplayName(id) + " guest experience"}>
                <div className="nac-branch-performance__card-head">
                  <h3><Store size={16} aria-hidden="true" /> {branchDisplayName(id)}</h3>
                </div>
                <div className="nac-branch-performance__reputation">
                  <p className="nac-branch-performance__caption">Google rating</p>
                  <GoogleReputationBadge
                    metrics={googleByBranch[id]}
                    loading={Boolean(googleLoadingByBranch[id] && googleByBranch[id]?.rating == null)}
                    compact
                  />
                </div>
                <dl className="nac-branch-performance__metrics">
                  <div><dt>Review scans</dt><dd>{displayActivityMetric(reviewStatus, rev.qr_scans)}</dd></div>
                  <div><dt>Conversion</dt><dd>{displayActivityMetric(reviewStatus, rev.conversion_pct, true)}</dd></div>
                </dl>
                <p className="nac-branch-performance__footnote">
                  {menuStatus === "success" && menu.sessions != null
                    ? formatCountMetric(menu.sessions) + " menu sessions · " + (menu.events == null ? "Events unavailable" : formatCountMetric(menu.events) + " events")
                    : menuStatus === "loading" ? "Menu activity loading…" : "Menu activity not available"}
                </p>
              </article>
            );
          })}
        </div>
      </section>
    </motion.div>
  );
}

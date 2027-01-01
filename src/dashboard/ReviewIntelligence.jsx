import { formatVisitPct } from "./utils/reviewVisitMetrics";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import {
  Star,
  RefreshCw,
  Camera,
  Users,
  GitBranch,
  AlertCircle,
  Trophy,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { fetchUnifiedReviewTruth, resolveReviewScope } from "../lib/unifiedReviewTruth";
import { generateDailySnapshot } from "./utils/unifiedIntelligenceApi";
import { buildEmployeePerformance } from "./engines/employeePerformanceEngine";
import {
  DEFAULT_RANGE,
  RANGE_OPTIONS,
  rangeToHours,
  defaultBranchId,
  rangeExportLabel,
} from "./utils/rangeState";
import { usePlatformFiltersOptional } from "./context/PlatformFiltersContext";
import { useRbacOptional } from "./context/RbacContext";
import { resolveOperationalTrust } from "../lib/analyticsUnifiedAdapter";
import OperationalTrustBadge from "./components/OperationalTrustBadge";
import { REVIEW_FUNNEL_SUBTITLE, REVIEW_METRIC } from "./config/reviewMetricLabels";
import { useGooglePlaceMetrics } from "./hooks/useGooglePlaceMetrics";
import { useGoogleReviewMovement } from "./hooks/useGoogleReviewMovement";
import GoogleReputationWithMovement from "./components/GoogleReputationWithMovement";
import PredictiveIntelligencePanel from "./components/PredictiveIntelligencePanel";
import ReviewNetworkIntegrityBanner from "./components/ReviewNetworkIntegrityBanner";
import "./styles/review-intelligence.css";
import "./styles/predictive-intelligence.css";
import "./styles/reviews-hub-polish.css";

import { REVIEW_BRANCH_OPTIONS as BRANCH_OPTIONS, reviewBranchDisplayName as branchDisplayName } from "../review/reviewBranchIdentity";
const CHART_TOOLTIP = {
  background: "rgba(8,10,12,0.94)",
  border: "1px solid rgba(215,188,138,0.35)",
  borderRadius: 12,
  color: "#f9f9f7",
  fontSize: 12,
};

export default function ReviewIntelligence({ embedded = false, prefetched = null }) {
  const platform = usePlatformFiltersOptional();
  const rbac = useRbacOptional();
  const [branchLocal, setBranchLocal] = useState(null);
  const [rangeLocal, setRangeLocal] = useState(DEFAULT_RANGE);
  const rawBranch = embedded && platform ? platform.branch : branchLocal;
  const reviewScope = useMemo(
    () => resolveReviewScope(rbac?.profile, rawBranch),
    [rbac?.profile, rawBranch],
  );
  const branch = reviewScope.displayBranch || (reviewScope.networkWide ? null : defaultBranchId());
  const selectedRange = embedded && platform ? platform.selectedRange : rangeLocal;
  const setBranch = embedded && platform ? () => {} : setBranchLocal;
  const setSelectedRange = embedded && platform ? () => {} : setRangeLocal;

  const [localKpis, setKpis] = useState(null);
  const [localStaffMerged, setStaffMerged] = useState([]);
  const [localDailyTrend, setDailyTrend] = useState([]);
  const [localBranchScans, setBranchScans] = useState([]);
  const [localBranchComparison, setBranchComparison] = useState([]);
  const [localLoading, setLoading] = useState(true);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [localError, setError] = useState("");
  const [localIntegrity, setIntegrity] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  // Render the prefetched result immediately; do not paint an earlier local copy
  // for a frame when the shared summary has settled.
  const kpis = prefetched ? prefetched.kpis : localKpis;
  const staffMerged = prefetched ? prefetched.staffMerged || [] : localStaffMerged;
  const dailyTrend = prefetched ? prefetched.dailyTrend || [] : localDailyTrend;
  const branchScans = prefetched ? prefetched.branchScans || [] : localBranchScans;
  const branchComparison = prefetched ? prefetched.branchComparison || [] : localBranchComparison;
  const loading = prefetched ? Boolean(prefetched.loading) : localLoading;
  const error = prefetched ? prefetched.error || "" : localError;
  const integrity = prefetched ? prefetched.integrity : localIntegrity;

  const configured = isSupabaseConfigured();
  const branchLabel = reviewScope.networkWide
    ? reviewScope.label
    : branchDisplayName(branch);
  const rangeLabel = rangeExportLabel(selectedRange);
  const { loading: googleLoading, forBranch: googleMetrics, byBranch: googleByBranch, loadingByBranch: googleLoadingByBranch = {}, scopeIds: googleScopeIds = [] } =
    useGooglePlaceMetrics(branch);
  const googleBadgeLoading = googleLoading;
  const { movementByBranch } = useGoogleReviewMovement({
    byBranch: googleByBranch,
    branchIds: googleScopeIds,
    enabled: configured,
    captureOnLoad: !embedded,
    periodRange: selectedRange,
  });
  const branchGoogleMovement = movementByBranch[branch] || null;

  const operationalTrust = useMemo(
    () =>
      resolveOperationalTrust({
        sessionEvents: Number(kpis?.qr_scans) || 0,
        partial: prefetched?.partial,
        dataSource: "review_events",
      }),
    [kpis?.qr_scans, prefetched?.partial],
  );

  const reviewDataForPredictive = useMemo(
    () => ({
      kpis,
      staffMerged,
      dailyTrend,
      branchScans,
      branchComparison,
      branch,
      networkWide: reviewScope.networkWide,
      scope: reviewScope,
      integrity,
      selectedRange,
      loading,
      error,
      filterKey: platform?.filterKey,
    }),
    [
      kpis,
      staffMerged,
      dailyTrend,
      branchScans,
      branchComparison,
      branch,
      reviewScope,
      integrity,
      selectedRange,
      loading,
      error,
      platform?.filterKey,
    ],
  );

  const applyPrefetched = useCallback((data) => {
    if (!data) return false;
    setKpis(data.kpis);
    setStaffMerged(data.staffMerged || []);
    setDailyTrend(data.dailyTrend || []);
    setBranchScans(data.branchScans || []);
    setBranchComparison(data.branchComparison || []);
    setIntegrity(data.integrity || null);
    setLoading(Boolean(data.loading));
    setError(data.error || "");
    return true;
  }, []);

  const load = useCallback(async () => {
    if (prefetched) {
      applyPrefetched(prefetched);
      return;
    }
    if (!configured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const hours = rangeToHours(selectedRange);

      const truth = await fetchUnifiedReviewTruth(supabase, {
        hours,
        profile: rbac?.profile,
        branch: rawBranch,
      });

      if (truth?.summary) {
        setKpis(truth.kpis);
        setStaffMerged(truth.staffMerged);
        setDailyTrend(truth.dailyTrend);
        setBranchComparison(truth.branchComparison);
        setBranchScans(truth.branchScans);
        setIntegrity(truth.integrity);
        if (truth.note) setError(truth.note);
        return;
      }

      throw new Error("Complete review summary is unavailable; please retry.");
    } catch (e) {
      setError(e.message || "Failed to load review intelligence");
    } finally {
      setLoading(false);
    }
  }, [rawBranch, selectedRange, configured, prefetched, applyPrefetched, rbac?.profile]);

  useEffect(() => {
    if (prefetched) {
      applyPrefetched(prefetched);
      return;
    }
    load();
  }, [prefetched, load, applyPrefetched]);

  const employees = useMemo(
    () =>
      buildEmployeePerformance(
        staffMerged.map((s) => ({
          ...s,
          name: s.name,
          role: s.role,
          branch: s.branch,
          generated: s.generated,
          google_clicks: s.google,
          opens: s.scans,
        })),
      ),
    [staffMerged],
  );

  const topStaff = staffMerged[0];
  const pendingReview = prefetched ? Boolean(prefetched.loading) : loading;
  const unavailableReview = !pendingReview && (prefetched ? Boolean(prefetched.partial || !prefetched.kpis) : Boolean(!kpis || error));

  const leaderboardData = useMemo(
    () =>
      staffMerged.slice(0, 10).map((s) => ({
        name: s.name.length > 14 ? `${s.name.slice(0, 13)}…` : s.name,
        scans: s.scans,
        google: s.google,
        conversion: s.conversion_pct,
      })),
    [staffMerged],
  );

  const reviewsByStaffData = useMemo(
    () =>
      staffMerged.slice(0, 8).map((s) => ({
        name: s.name.length > 12 ? `${s.name.slice(0, 11)}…` : s.name,
        reviews: s.generated,
      })),
    [staffMerged],
  );

  const handleSnapshot = async () => {
    setSnapshotBusy(true);
    try {
      await generateDailySnapshot(branch);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSnapshotBusy(false);
    }
  };

  if (!configured) {
    return (
      <motion.div className="rev-intel-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <p className="rev-intel-muted">Connect Supabase to enable Review Intelligence.</p>
      </motion.div>
    );
  }

  return (
    <motion.div className={`rev-intel-wrap ${embedded ? "rev-intel-wrap--embedded" : ""}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {!pendingReview && !unavailableReview && kpis?.qr_scans != null && <OperationalTrustBadge trust={operationalTrust} />}
      {!embedded && (
      <header className="rev-intel-header">
        <motion.div className="rev-intel-header-top">
          <p className="rev-intel-kicker">NAC REVIEW OS</p>
          <h1>Review Intelligence</h1>
          <p className="rev-funnel-subtitle">{REVIEW_FUNNEL_SUBTITLE}</p>
          <p className="rev-intel-sub">
            {branchLabel} · {rangeLabel}
            {selectedRange === "today" ? " · 3:00 AM – 2:59 AM (Asia/Riyadh)" : ""}
          </p>
          <div className="rev-google-rep-row">
            <GoogleReputationWithMovement
              metrics={googleMetrics}
              movement={branchGoogleMovement}
              loading={googleBadgeLoading}
              showName
            />
          </div>
        </motion.div>

        <motion.div
          className="rev-intel-controls"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          role="toolbar"
          aria-label="Review intelligence filters"
        >
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            className="rev-ctrl-select"
            aria-label="Branch"
          >
            {BRANCH_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>

          <motion.div className="rev-ctrl-group">
            {RANGE_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.title}
                className={`rev-ctrl-btn rev-ctrl-gold ${selectedRange === t.id ? "active" : ""}`}
                onClick={() => setSelectedRange(t.id)}
              >
                {t.label}
              </button>
            ))}
          </motion.div>

          <button type="button" className="rev-ctrl-btn rev-ctrl-action" onClick={load} disabled={loading} aria-label="Refresh">
            <RefreshCw size={14} className={loading ? "nac-bi-spin" : ""} />
          </button>
          <button type="button" className="rev-ctrl-btn rev-ctrl-action" onClick={handleSnapshot} disabled={snapshotBusy}>
            <Camera size={14} /> Snapshot
          </button>
        </motion.div>
      </header>
      )}

      {error && (
        <motion.div className="rev-intel-alert" role="alert">
          <AlertCircle size={16} /> {error}
        </motion.div>
      )}

      {embedded && (
        <div className="rev-summary-heading">
          <div>
            <p className="rev-summary-kicker">Review performance</p>
            <h2>{branchLabel}</h2>
            <p>{rangeLabel}{selectedRange === "today" ? " · Riyadh business day" : ""}</p>
          </div>
          {!reviewScope.networkWide && (
            <div className="rev-summary-rating">
              <span>Google rating · Latest available</span>
              <GoogleReputationWithMovement
                metrics={googleMetrics}
                movement={branchGoogleMovement}
                loading={googleBadgeLoading}
                compact
              />
            </div>
          )}
        </div>
      )}

      {embedded && reviewScope.networkWide && (pendingReview || unavailableReview || branchComparison.length === 0) && googleScopeIds.length > 0 && (
        <section className="rev-summary-reputation" aria-label="Google ratings by permitted branch">
          <p className="rev-summary-note">Google ratings · Latest available, independent of activity totals</p>
          <div className="rev-summary-reputation-grid">
            {googleScopeIds.map((id) => <article key={id}>
              <strong>{branchDisplayName(id)}</strong>
              <GoogleReputationWithMovement metrics={googleByBranch[id]} movement={movementByBranch[id]} loading={Boolean(googleLoadingByBranch[id])} compact />
            </article>)}
          </div>
        </section>
      )}
      {pendingReview ? (
        <p className="rev-summary-status" role="status">Loading review performance…</p>
      ) : unavailableReview ? (
        <p className="rev-summary-status" role="status">Review totals unavailable for the selected period. This does not mean zero activity.{reviewScope.networkWide ? " Google ratings remain branch-specific." : ""}</p>
      ) : (
        <>
          <motion.div className="rev-kpi-grid rev-summary-kpis" layout>
            <motion.div className="rev-kpi-card rev-summary-primary" whileHover={{ y: -2 }}>
              <span>{REVIEW_METRIC.cardTaps}</span>
              <strong>{kpis?.qr_scans ?? "Unavailable"}</strong>
              <small className="rev-kpi-insight">QR/NFC · {rangeLabel}</small>
            </motion.div>
            <motion.div className="rev-kpi-card" whileHover={{ y: -2 }}>
              <span>{REVIEW_METRIC.googleRedirects}</span>
              <strong>{kpis?.google_redirects ?? "Unavailable"}</strong>
              <small className="rev-kpi-insight">Reached Google step</small>
            </motion.div>
            <motion.div className="rev-kpi-card" whileHover={{ y: -2 }}>
              <span>{REVIEW_METRIC.tapToGooglePct}</span>
              <strong>{formatVisitPct(kpis?.conversion_pct)}</strong>
              <small className="rev-kpi-insight">Per tracked QR visit</small>
            </motion.div>
            <motion.div className="rev-kpi-card" whileHover={{ y: -2 }}>
              <span>{REVIEW_METRIC.reviewInteractions}</span>
              <strong>{kpis?.reviews_generated ?? "Unavailable"}</strong>
              <small className="rev-kpi-insight">Generated pages</small>
            </motion.div>
          </motion.div>
          <p className="rev-summary-note">QR visits are card-entry sessions, not unique guests. Reaching Google does not confirm a published review.</p>

          <ReviewNetworkIntegrityBanner integrity={integrity} />

          {branchComparison.length > 0 && (
          <section className="rev-section rev-summary-branches">
            <h2>
              <GitBranch size={18} /> Branch comparison
            </h2>
            <p className="rev-summary-note">Google ratings are per branch, using the latest available rating or stored snapshot.</p>
            <div className="rev-branch-table rev-summary-branch-table">
              <motion.div className="rev-branch-row head">
                <span>Branch</span>
                <span>Google rating</span>
                <span>QR visits</span>
                <span>Interactions</span>
                <span>Converted visits</span>
                <span>Visit conversion %</span>
              </motion.div>
              {branchComparison.map((row) => (
                <div
                  key={row.branch_id}
                  className={`rev-branch-row ${row.branch_id === branch ? "rev-branch-highlight" : ""}`}
                >
                  <span className="rev-summary-branch-name">{branchDisplayName(row.branch_id)}</span>
                  <span className="rev-branch-google-cell"><small className="rev-mobile-field-label">Google rating · Latest</small>
                    <GoogleReputationWithMovement
                      metrics={googleByBranch[row.branch_id]}
                      movement={movementByBranch[row.branch_id]}
                      loading={Boolean(googleLoadingByBranch[row.branch_id])}
                      compact
                    />
                  </span>
                  <span><small className="rev-mobile-field-label">QR visits</small>{row.qr_scans ?? "Unavailable"}</span>
                  <span><small className="rev-mobile-field-label">Interactions</small>{row.reviews_generated ?? "Unavailable"}</span>
                  <span><small className="rev-mobile-field-label">Converted visits</small>{row.google_redirects ?? "Unavailable"}</span>
                  <span><small className="rev-mobile-field-label">Conversion</small>{formatVisitPct(row.conversion_pct)}</span>
                </div>
              ))}
            </div>
          </section>
          )}

          <details className="rev-summary-details" open={showDetail} onToggle={(event) => setShowDetail(event.currentTarget.open)}>
            <summary>Staff performance, trends &amp; tracking diagnostics</summary>
            {showDetail && <>
              <div className="rev-summary-diagnostics">
                <p>Review page opens: <strong>{kpis?.review_page_opens ?? "Unavailable"}</strong></p>
                <p>Tracked session IDs: <strong>{kpis?.unique_review_visitors ?? "Unavailable"}</strong></p>
                <p>Raw scan events: <strong>{kpis?.raw_qr_scans ?? "Unavailable"}</strong></p>
                <p>Raw redirects: <strong>{kpis?.raw_google_redirects ?? "Unavailable"}</strong></p>
                <p>Unmatched redirects: <strong>{kpis?.unmatched_redirects ?? "Unavailable"}</strong></p>
                <p>Scans without reliable tracking: <strong>{kpis?.unidentifiable_scans ?? "Unavailable"}</strong></p>
                {topStaff && <p><Trophy size={14} /> Top staff: <strong>{topStaff.name}</strong> · {topStaff.scans ?? "Unavailable"} QR visits · {formatVisitPct(topStaff.conversion_pct)} to Google</p>}
              </div>

          <PredictiveIntelligencePanel
            reviewData={reviewDataForPredictive}
            showBranchScores={reviewScope.networkWide || !branch || embedded}
            compact={embedded}
          />

          {branchScans.some((row) => row.scans > 0) && (
            <section className="rev-section">
              <h2>
                <GitBranch size={18} /> QR visits by branch (QR/NFC)
              </h2>
              <motion.div className="rev-branch-table">
                <motion.div className="rev-branch-row head">
                  <span>Branch</span>
                  <span>QR visits</span>
                </motion.div>
                {branchScans.map((row) => (
                  <div
                    key={row.branch_id}
                    className={`rev-branch-row ${row.branch_id === branch ? "rev-branch-highlight" : ""}`}
                  >
                    <span>{branchDisplayName(row.branch_id)}</span>
                    <span>{row.scans}</span>
                  </div>
                ))}
              </motion.div>
            </section>
          )}

          {staffMerged.length > 0 && (
            <section className="rev-section">
              <h2>
                <Users size={18} /> Staff performance table
              </h2>
              <div className="rev-staff-table-wrap">
                <table className="rev-staff-table">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Role</th>
                      <th>Branch</th>
                      <th>QR visits</th>
                      <th>Page opens</th>
                      <th>Interactions</th>
                      <th>Copies</th>
                      <th>Converted visits</th>
                      <th>Visit conversion %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffMerged.map((s) => (
                      <tr key={`${s.branch || "unknown"}::${s.name}`}>
                        <td>
                          <strong>{s.name}</strong>
                        </td>
                        <td>{s.role || "—"}</td>
                        <td>{branchDisplayName(s.branch)}</td>
                        <td>{s.scans}</td>
                        <td>{s.review_opens}</td>
                        <td>{s.generated}</td>
                        <td>{s.copy}</td>
                        <td>{s.google}</td>
                        <td>{formatVisitPct(s.conversion_pct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="rev-charts-grid">
            {leaderboardData.length > 0 && (
              <section className="rev-section rev-chart-panel">
                <h2>
                  <Users size={18} /> Staff leaderboard
                </h2>
                <div className="rev-chart-box">
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={leaderboardData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--nac-ent-hairline, rgba(255,255,255,0.06))" />
                      <XAxis dataKey="name" tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 10 }} />
                      <YAxis tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 10 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP} />
                      <Bar dataKey="scans" name="QR visits" fill="#4ecdc4" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="google" name="Converted visits" fill="#d7bc8a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            {dailyTrend.length > 0 && (
              <section className="rev-section rev-chart-panel">
                <h2>
                  <TrendingUp size={18} /> Daily QR visit trend
                </h2>
                <motion.div className="rev-chart-box">
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={dailyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--nac-ent-hairline, rgba(255,255,255,0.06))" />
                      <XAxis dataKey="date" tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 9 }} />
                      <YAxis tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 10 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP} />
                      <Line type="monotone" dataKey="scans" stroke="#4ecdc4" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </motion.div>
              </section>
            )}

            {reviewsByStaffData.length > 0 && (
              <section className="rev-section rev-chart-panel">
                <h2>
                  <Star size={18} /> Review interactions by staff
                </h2>
                <div className="rev-chart-box">
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={reviewsByStaffData} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--nac-ent-hairline, rgba(255,255,255,0.06))" />
                      <XAxis type="number" tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 10 }} />
                      <YAxis type="category" dataKey="name" width={72} tick={{ fill: "var(--nac-ent-ink-muted, #c5d0d2)", fontSize: 10 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP} />
                      <Bar dataKey="reviews" name="Interactions" fill="#d7bc8a" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}
          </div>

          <section className="rev-section">
            <h2>
              <Users size={18} /> Employee cards
            </h2>
            <div className="rev-emp-grid">
              {staffMerged.length === 0 ? (
                <p className="rev-intel-muted">No staff activity in this period yet.</p>
              ) : (
                staffMerged.map((emp) => {
                  const perf = employees.find((e) => e.name === emp.name && e.branch === emp.branch);
                  return (
                    <motion.div key={`${emp.branch || "unknown"}::${emp.name}`} className="rev-emp-card" whileHover={{ scale: 1.01 }}>
                      <div className="rev-emp-top">
                        <strong>{emp.name}</strong>
                        {perf && <span className="rev-badge">{perf.classification.label}</span>}
                      </div>
                      <p className="rev-emp-role">{emp.role || perf?.role || "Staff"}</p>
                      {perf && <p className="rev-emp-reason">{perf.classification.reason}</p>}
                      <div className="rev-emp-metrics">
                        <span>{emp.scans} QR visits</span>
                        <span>{emp.generated} interactions</span>
                        <span>{emp.copy} copies</span>
                        <span>{emp.google} converted visits</span>
                        <span>{formatVisitPct(emp.conversion_pct)} to Google</span>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </section>

            </>}
          </details>
        </>
      )}
    </motion.div>
  );
}

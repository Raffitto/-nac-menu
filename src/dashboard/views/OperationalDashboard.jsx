import React, { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { formatExecutiveCount, executiveHeadline } from "../../lib/metricContract";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Crown,
  FolderOpen,
  Languages,
  Layers,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Timer,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useOperationalDashboard } from "../hooks/useOperationalDashboard";
import PlatformStatusBanner from "../components/PlatformStatusBanner";
import ExecutiveCommercialOverview from "../components/ExecutiveCommercialOverview";
import OperationalTrustBadge from "../components/OperationalTrustBadge";
import SessionStabilizationDiagnostics from "../components/SessionStabilizationDiagnostics";
import LiveActivity from "../components/LiveActivity";
import FunnelChart from "../components/FunnelChart";
import SessionQuality from "../components/SessionQuality";
import InsightEngine from "../components/InsightEngine";
import { assessOperationalHealth } from "../engines/operationalHealthEngine";
import { CATEGORY_NAMES, formatDuration } from "../utils/formatters";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { generateOperationalDashboardInsights } from "../utils/operationalInsightsIntegrity";
import { humanizeActivityFeedRow } from "../utils/activityFeedHumanize";
import {
  operationalRangeContextNote,
  monthSevenDayIntegrityWarning,
  rememberSevenDayMenuQr,
  readCachedSevenDayMenuQr,
} from "../../lib/operationalRangeHelpers";
import { getMetricLabel, METRIC_IDS } from "../../intelligence/metrics/metricDefinitions";
import { canonicalAddonInteractionCount } from "../../lib/menuEventTypes";
import { markBoot } from "../../lib/bootTelemetry";
import "../styles/operational-dashboard.css";

const HourlyScanChart = lazy(() => import("../components/HourlyScanChart"));

function ev(byType, key) {
  return Number(byType?.[key]) || 0;
}

function InfoTip({ text }) {
  const [show, setShow] = React.useState(false);
  return (
    <span
      className="nac-bi-infotip-wrap"
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
      onClick={() => setShow((s) => !s)}
      role="presentation"
    >
      <AlertTriangle size={14} className="nac-bi-infotip-icon" style={{ opacity: 0.5 }} />
      {show && <span className="nac-bi-infotip-bubble">{text}</span>}
    </span>
  );
}

export default function OperationalDashboard({
  session,
  dashboard: injectedDashboard = null,
  active = true,
}) {
  const filters = usePlatformFiltersOptional();
  const localDashboard = useOperationalDashboard({
    // Parent AdminDashboard owns the fetch when `dashboard` is injected (avoids double RPC).
    enabled: Boolean(session) && !injectedDashboard && active,
    refreshIntervalMs: filters?.liveMode && active && !injectedDashboard ? 30000 : 0,
  });
  const {
    data,
    loading,
    refreshing,
    error,
    platformStatus,
    operationalTrust,
    partial,
    note,
    reviewPartialNote,
    activityFeed,
    activeGuestsNow,
    activeGuestsStatus = "success",
    reload,
  } = injectedDashboard || localDashboard;

  const funnel = data?.funnel || {};
  const menuQrScans =
    Number(data?.menu_qr_scans) || Number(funnel.qr_scans) || 0;
  const totalSessions = Number(data?.total_sessions) || menuQrScans;
  const byType = data?.by_event_type || {};
  const itemOpenCount = Number(funnel.item_opens) || ev(byType, "item_open");
  const reviewQrScans = Number(data?.review_qr_scans) || 0;
  const addOnClickCount = Number(funnel.addon_clicks)
    || canonicalAddonInteractionCount(byType)
    || ev(byType, "add_on_click")
    || ev(byType, "addon_interaction");
  const reviewRedirect = Number(funnel.review_redirect) || 0;
  const googleReviewOpen = Number(funnel.google_review_open) || 0;

  const langStats = data?.session_language || {};
  const arCount = Number(langStats.ar_sessions) || 0;
  const enCount = Number(langStats.en_sessions) || 0;
  const totalLangSessions = Number(langStats.total_sessions) || arCount + enCount;
  const arabicPct = Number(langStats.arabic_pct) || 0;
  const englishPct = Number(langStats.english_pct) || 0;

  const avgTimeSpent = Number(data?.avg_time_spent) || 0;
  const bounceSessions = Number(data?.bounce_sessions) || 0;
  const deepSessions = Number(data?.deep_sessions) || 0;
  const bouncePct = totalSessions > 0 ? Math.round((bounceSessions / totalSessions) * 100) : 0;
  const deepPct = totalSessions > 0 ? Math.round((deepSessions / totalSessions) * 100) : 0;
  const addOnRate = itemOpenCount > 0 ? ((addOnClickCount / itemOpenCount) * 100).toFixed(1) : "0";
  const returningSessions = Number(data?.returning_sessions) || 0;
  const returningPct = menuQrScans > 0 ? Math.round((returningSessions / menuQrScans) * 100) : 0;
  const reviewConversionPct = Number(data?.review_kpis?.review_conversion_pct) || 0;

  const scanChart = data?.scan_chart || { rows: [], title: "Menu QR scans", usesQrEventsOnly: false };
  const hourlyData = scanChart.rows || [];
  const scanChartTitle = scanChart.title || "Menu QR scans";

  const sessionQuality = data?.session_quality || {};
  const sessionDiagnostics = data?.session_diagnostics || null;
  const deadZones = data?.dead_zones || [];
  const lostSearches = data?.lost_searches || [];
  const topItems = data?.top_items || [];
  const topCategories = data?.top_categories || [];
  const topSearches = data?.top_searches || [];
  const topAddonPairs = data?.top_addon_pairs || [];
  const insights = useMemo(() => generateOperationalDashboardInsights(data), [data]);
  const funnelStageMetrics = data?.funnel_stage_metrics;
  const selectedRange = filters?.selectedRange || "today";

  React.useEffect(() => {
    if (selectedRange === "7d" && menuQrScans > 0) {
      rememberSevenDayMenuQr(menuQrScans);
    }
  }, [selectedRange, menuQrScans]);

  const rangeContextNote = operationalRangeContextNote(selectedRange);
  const monthIntegrityWarning = monthSevenDayIntegrityWarning({
    selectedRange,
    monthQr: menuQrScans,
    sevenDayQr: readCachedSevenDayMenuQr(),
  });

  const health = useMemo(
    () =>
      assessOperationalHealth({
        sessions: totalSessions,
        bouncePct,
        deepPct,
        addOnRate: Number(addOnRate),
        returningPct,
        reviewConversionPct,
        avgTimeSpent,
        itemOpens: itemOpenCount,
      }),
    [
      totalSessions,
      bouncePct,
      deepPct,
      addOnRate,
      returningPct,
      reviewConversionPct,
      avgTimeSpent,
      itemOpenCount,
    ],
  );

  if (loading && !data) {
    return (
      <section className="nac-ops-dash">
        <div className="stats-grid" style={{ marginTop: 28 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="nac-bi-skeleton" style={{ height: 140 }} />
          ))}
        </div>
      </section>
    );
  }

  if (error && !data) {
    return (
      <motion.div className="big-glass-card" style={{ marginTop: 28, borderColor: "rgba(220,80,80,0.3)" }}>
        <p style={{ color: "#f5c4c4" }}>{error}</p>
        <button type="button" className="glass-pill" style={{ marginTop: 12 }} onClick={reload}>
          Retry
        </button>
      </motion.div>
    );
  }

  if (!data) return null;

  const busy = Boolean(loading || refreshing);

  return (
    <OperationalDashboardBody
      session={session}
      data={data}
      busy={busy}
      refreshing={refreshing}
      reload={reload}
      filters={filters}
      platformStatus={platformStatus}
      operationalTrust={operationalTrust}
      partial={partial}
      note={note}
      reviewPartialNote={reviewPartialNote}
      error={error}
      activityFeed={activityFeed}
      activeGuestsNow={activeGuestsNow}
      activeGuestsStatus={activeGuestsStatus}
      active={active}
      menuQrScans={menuQrScans}
      reviewQrScans={reviewQrScans}
      totalSessions={totalSessions}
      reviewRedirect={reviewRedirect}
      googleReviewOpen={googleReviewOpen}
      reviewConversionPct={reviewConversionPct}
      avgTimeSpent={avgTimeSpent}
      totalLangSessions={totalLangSessions}
      englishPct={englishPct}
      arabicPct={arabicPct}
      health={health}
      funnel={funnel}
      funnelStageMetrics={funnelStageMetrics}
      sessionQuality={sessionQuality}
      selectedRange={selectedRange}
      scanChart={scanChart}
      scanChartTitle={scanChartTitle}
      hourlyData={hourlyData}
      topItems={topItems}
      topCategories={topCategories}
      topSearches={topSearches}
      topAddonPairs={topAddonPairs}
      addOnRate={addOnRate}
      addOnClickCount={addOnClickCount}
      insights={insights}
      rangeContextNote={rangeContextNote}
      monthIntegrityWarning={monthIntegrityWarning}
      sessionDiagnostics={sessionDiagnostics}
      deadZones={deadZones}
      lostSearches={lostSearches}
    />
  );
}

function OperationalDashboardBody(props) {
  const {
    session,
    data,
    busy,
    refreshing,
    reload,
    filters,
    platformStatus,
    operationalTrust,
    partial,
    note,
    reviewPartialNote,
    error,
    activityFeed,
    activeGuestsNow,
    activeGuestsStatus = "success",
    active = true,
    totalSessions,
    googleReviewOpen,
    reviewConversionPct,
    avgTimeSpent,
    totalLangSessions,
    englishPct,
    arabicPct,
    health,
    funnel,
    funnelStageMetrics,
    sessionQuality,
    selectedRange,
    scanChart,
    scanChartTitle,
    hourlyData,
    topItems,
    topCategories,
    topSearches,
    topAddonPairs,
    addOnRate,
    addOnClickCount,
    insights,
    rangeContextNote,
    monthIntegrityWarning,
    sessionDiagnostics,
    deadZones = [],
    lostSearches = [],
  } = props;

  const [tier2Ready, setTier2Ready] = useState(false);
  useEffect(() => {
    markBoot("ops_tier1_painted");
    const t = window.setTimeout(() => setTier2Ready(true), 50);
    return () => window.clearTimeout(t);
  }, []);

  const langStats = data?.session_language || {};
  const arCount = Number(langStats.ar_sessions) || 0;
  const enCount = Number(langStats.en_sessions) || 0;
  const headline = executiveHeadline(data);

  return (
    <section className="nac-ops-dash nac-ops-dash--executive">
      <ExecutiveCommercialOverview branchId={filters?.branch || "khobar"} enabled={Boolean(session) && active} />
      {!filters?.branch ? (
        <p className="nac-ent-muted" data-testid="network-overview-note">
          Network overview uses authorized branches only. Hettin stays unpublished.
        </p>
      ) : null}
      {error ? (
        <div className="nac-ops-user-note nac-ops-range-note--warn" role="alert">
          <p>{error}</p>
          <button type="button" className="nac-ent-btn nac-ent-btn--secondary" style={{ marginTop: 8 }} onClick={reload}>
            Retry
          </button>
        </div>
      ) : null}
    </section>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertCircle,
  BarChart3,
  FolderOpen,
  Languages,
  Layers,
  LogOut,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { supabase } from "../lib/supabase";
import { usePlatformFiltersOptional } from "./context/PlatformFiltersContext";
import { rangeExportLabel, rangeToHours } from "./utils/rangeState";
import { qrSessionPeriodLabel, qrSessionsForPeriod, returningSessionPercent } from "./utils/sessionFigures";
import { businessDayExportNote, periodLabelFromHours } from "./utils/businessDay";
import { formatDayLabel, formatHourLabel } from "./utils/formatters";
import { loadCachedSessionAnalytics } from "../lib/sessionAnalyticsApi";
import { resolveOperationalTrust } from "../lib/analyticsUnifiedAdapter";
import OperationalTrustBadge from "./components/OperationalTrustBadge";
import SessionStabilizationDiagnostics from "./components/SessionStabilizationDiagnostics";
import { canonicalAddonInteractionCount } from "../lib/menuEventTypes";
import InternalOpsStatusPanel from "./components/InternalOpsStatusPanel";
import NacAnalyticsSignIn from "./components/NacAnalyticsSignIn";
import { usePlatformSession } from "./hooks/usePlatformSession";
import { mapAuthError } from "../lib/platformAuth";
import "./styles/analytics-dashboard.css";

const CATEGORY_NAMES = {
  brunch: "Brunch",
  daytime: "Daytime",
  breakfast: "Breakfast",
  evening: "Evening",
  desserts: "Desserts",
  drinks: "Drinks",
};

const CHART_GOLD = "#d7bc8a";
const CHART_TEAL = "#4a6d76";
const CHART_MUTED = "rgba(249,249,247,0.45)";

const tooltipStyle = {
  background: "rgba(8,10,12,0.94)",
  border: "1px solid rgba(143,122,87,0.28)",
  borderRadius: "14px",
  color: "#f9f9f7",
  fontSize: "12px",
};

function useAnimatedInt(target, active = true) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!active) return;
    setValue(0);
    let frame;
    const start = performance.now();
    const dur = 820;
    const end = Math.max(0, Math.round(Number(target) || 0));

    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - (1 - p) ** 3;
      setValue(Math.round(end * eased));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, active]);

  return value;
}

function formatCategoryId(id) {
  if (!id) return "—";
  return CATEGORY_NAMES[id] || id.replace(/-/g, " ");
}


function eventCount(byEventType, key) {
  if (!byEventType || typeof byEventType !== "object") return 0;
  const v = byEventType[key];
  if (typeof v === "number" && !Number.isNaN(v)) return v;
  const n = Number(v);
  return Number.isNaN(n) ? 0 : n;
}

export default function AnalyticsDashboard() {
  const filters = usePlatformFiltersOptional();
  const { session, checked: authChecked, issue: authIssue } = usePlatformSession();

  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("Aggregating analytics…");
  const [error, setError] = useState("");
  const [partialNote, setPartialNote] = useState("");
  const [opsNotes, setOpsNotes] = useState([]);
  const [aggregates, setAggregates] = useState(null);
  const [feed, setFeed] = useState([]);
  const [topAddons, setTopAddons] = useState([]);
  const [byRole, setByRole] = useState({});
  const [byBranch, setByBranch] = useState({});
  const [operationalTrust, setOperationalTrust] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [fromCache, setFromCache] = useState(false);

  const loadData = useCallback(async ({ invalidate = false } = {}) => {
    if (!supabase || !session) return;
    setLoading(true);
    setLoadingMessage("Aggregating analytics…");
    setError("");
    setPartialNote("");
    setOpsNotes([]);

    try {
      const result = await loadCachedSessionAnalytics(supabase, filters, { invalidate });
      setUpdatedAt(result.updatedAt || Date.now());
      setFromCache(Boolean(result.fromCache));
      setAggregates(result.aggregates);
      setTopAddons(result.topAddons);
      setFeed(result.feed || []);
      setByRole(result.byRole || {});
      setByBranch(result.byBranch || {});
      setOpsNotes(result.opsNotes || []);
      setOperationalTrust(
        resolveOperationalTrust({
          sessionPartial: Boolean(result.partial),
          note: result.note,
          sessionEvents: Number(result.aggregates?.total_events) || 0,
          dataSource: "session_analytics",
        }),
      );
      if (result.partial && result.note) {
        setPartialNote(result.note);
      }
    } catch (e) {
      const msg = e?.message || "Failed to load analytics.";
      const isTimeout =
        msg.toLowerCase().includes("timeout") || msg.toLowerCase().includes("canceling statement");
      setError(
        isTimeout
          ? "Analytics query timed out. Try a shorter date range or select a single branch."
          : mapAuthError(msg),
      );
      setAggregates(null);
      setFeed([]);
      setTopAddons([]);
      setByRole({});
      setByBranch({});
    } finally {
      setLoading(false);
      setLoadingMessage("Aggregating analytics…");
    }
  }, [session, filters]);

  useEffect(() => {
    if (session) loadData();
    else {
      setAggregates(null);
      setFeed([]);
      setTopAddons([]);
    }
  }, [session, loadData]);

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setAggregates(null);
    setFeed([]);
    setTopAddons([]);
  };

  const langChartData = useMemo(() => {
    if (!aggregates?.by_language) return [];
    return Object.entries(aggregates.by_language).map(([name, value]) => ({
      name: name === "ar" ? "Arabic" : name === "en" ? "English" : name,
      value,
    }));
  }, [aggregates]);

  const eventTypeData = useMemo(() => {
    if (!aggregates?.by_event_type) return [];
    return Object.entries(aggregates.by_event_type)
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 14);
  }, [aggregates]);

  const hourlyGranularity = aggregates?.by_hour?.[0]?.granularity || "hour";

  const hourlyData = useMemo(() => {
    const raw = aggregates?.by_hour;
    if (!Array.isArray(raw)) return [];
    return raw.map((row) => ({
      label:
        row.label ||
        (hourlyGranularity === "day"
          ? formatDayLabel(row.hour)
          : formatHourLabel(row.hour, row.granularity || "hour")),
      count: Number(row.count) || 0,
    }));
  }, [aggregates, hourlyGranularity]);

  const roleChartData = useMemo(() => {
    return Object.entries(byRole || {})
      .map(([name, value]) => ({ name, value: Number(value) || 0 }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [byRole]);

  const branchChartData = useMemo(() => {
    return Object.entries(byBranch || {})
      .map(([name, value]) => ({ name, value: Number(value) || 0 }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [byBranch]);

  const totalEvents = aggregates?.total_events ?? 0;
  const totalSessions = aggregates?.total_sessions ?? 0;
  const byEventType = aggregates?.by_event_type || {};
  const categoryOpenCount = eventCount(byEventType, "category_open");
  const itemOpenCount = eventCount(byEventType, "item_open");
  const addOnClickCount =
    Number(byEventType.addon_interaction) || canonicalAddonInteractionCount(byEventType);
  const sessionOps = aggregates?.session_operational || {};
  const languageChangeCount = eventCount(byEventType, "language_change");
  const qrSessionStarts = qrSessionsForPeriod(aggregates);
  const qrSessionLabel = qrSessionPeriodLabel(filters?.selectedRange || "today");
  const todayQrSessions = aggregates?.today_qr_sessions == null ? null : Number(aggregates.today_qr_sessions);

  // Advanced session intelligence
  const avgTimeSpent = Number(aggregates?.avg_time_spent) || 0;
  const avgItemsPerSession = Number(aggregates?.avg_items_per_session) || 0;
  const bounceSessions = aggregates?.bounce_sessions == null ? null : Number(aggregates.bounce_sessions);
  const deepSessions = aggregates?.deep_sessions == null ? null : Number(aggregates.deep_sessions);
  const bouncePercent = bounceSessions == null || totalSessions <= 0 ? null : Math.round((bounceSessions / totalSessions) * 100);
  const deepPercent = deepSessions == null || totalSessions <= 0 ? null : Math.round((deepSessions / totalSessions) * 100);
  const topSearches = aggregates?.top_searches || [];
  const returningPercent = returningSessionPercent(aggregates);
  const modalEngagementEvents = Number(aggregates?.modal_engagement_events) || 0;
  const addOnConversionRate = itemOpenCount > 0 ? ((addOnClickCount / itemOpenCount) * 100).toFixed(1) : "0";
  const modalEngagementRate = itemOpenCount > 0 ? ((modalEngagementEvents / itemOpenCount) * 100).toFixed(1) : "0";

  const animEvents = useAnimatedInt(totalEvents, Boolean(aggregates) && !loading);
  const animSessions = useAnimatedInt(
    totalSessions,
    Boolean(aggregates) && !loading
  );

  const pieColors = [CHART_TEAL, CHART_GOLD, "#5c6b70", "#7a6048", "#3d4f54"];

  if (!authChecked) {
    return <NacAnalyticsSignIn checking kicker="Session Analytics" />;
  }

  if (!session) {
    return <NacAnalyticsSignIn kicker="Session Analytics" sessionIssue={authIssue} />;
  }

  return (
    <div className="nac-an relative min-h-80vh pb-12">
      <div className="nac-an__bg" />
      <div className="nac-an__inner">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-8 pt-2">
          <div>
            <p className="text-xs text-gold mb-2 tracking-wide">NAC KHOBAR</p>
            <h1 className="text-4xl font-semibold mb-2">Live analytics</h1>
            <p className="text-sm text-white/55 max-w-xl">
              Real-time guest behavior data
              {session?.user?.email && (
                <span className="text-white/40"> · {session.user.email}</span>
              )}
            </p>
            <p className="text-xs text-white/40 mt-2">
              {periodLabelFromHours(filters?.timeRangeHours ?? rangeToHours(filters?.selectedRange || "today"))}
              {" · "}
              {businessDayExportNote()}
              {updatedAt ? ` · ${fromCache ? "saved rollup" : "rollup"} ${new Date(updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" })} Asia/Riyadh` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <OperationalTrustBadge trust={operationalTrust} />
            <span className="nac-an__pill">
              <Sparkles size={14} />
              {fromCache ? "Saved" : "Live"}
            </span>
            <button
              type="button"
              className="nac-an__btn"
              onClick={() => loadData({ invalidate: true })}
              disabled={loading}
            >
              <RefreshCw size={16} className={loading ? "nac-an-spin" : ""} />
              Refresh
            </button>
            <button
              type="button"
              className="nac-an__btn"
              onClick={handleSignOut}
            >
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </div>

        <InternalOpsStatusPanel notes={opsNotes} />
        <SessionStabilizationDiagnostics diagnostics={aggregates?.session_diagnostics} />
        {partialNote && (
          <p className="nac-ops-user-note mb-6">{partialNote}</p>
        )}

        {error && (
          <div className="nac-an__error mb-6 flex items-start gap-2">
            <AlertCircle className="shrink-0 mt-05" size={18} />
            <span>{error}</span>
          </div>
        )}

        {loading && !aggregates && (
          <div className="mb-4 text-sm text-white/50 flex items-center gap-2">
            <RefreshCw size={16} className="nac-an-spin" />
            {loadingMessage}
          </div>
        )}

        {loading && !aggregates && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="nac-an__card">
                <div className="nac-an__skeleton h-4 w-24 mb-4" />
                <div className="nac-an__skeleton h-10 w-20" />
              </div>
            ))}
          </div>
        )}

        {aggregates && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-6">
              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.02 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Activity size={14} className="text-gold" />
                  Total events
                </div>
                <div className="nac-an__stat-value">{animEvents.toLocaleString()}</div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.04 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Users size={14} className="text-gold" />
                  Sessions
                </div>
                <div className="nac-an__stat-value">
                  {animSessions.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.06 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <FolderOpen size={14} className="text-gold" />
                  Category opens
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {categoryOpenCount.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Layers size={14} className="text-gold" />
                  Item opens
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {itemOpenCount.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <PlusCircle size={14} className="text-gold" />
                  Add-on clicks
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {addOnClickCount.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Languages size={14} className="text-gold" />
                  Language toggles
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {languageChangeCount.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Users size={14} className="text-gold" />
                  {qrSessionLabel}
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {qrSessionStarts == null ? "—" : qrSessionStarts.toLocaleString()}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.16 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Activity size={14} className="text-gold" />
                  Today's opens
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {todayQrSessions == null ? "—" : todayQrSessions.toLocaleString()}
                </div>
                
              </motion.div>
            </div>

            {/* Session Intelligence */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mb-6">
              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.18 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Zap size={14} className="text-gold" />
                  Avg time spent
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {avgTimeSpent >= 60
                    ? `${Math.floor(avgTimeSpent / 60)}m ${avgTimeSpent % 60}s`
                    : avgTimeSpent > 0 ? `${avgTimeSpent}s` : "—"}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Layers size={14} className="text-gold" />
                  Avg items / session
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {avgItemsPerSession > 0 ? avgItemsPerSession : "—"}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <TrendingUp size={14} className="text-gold" />
                  Bounce sessions
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {bouncePercent == null ? "—" : `${bouncePercent}%`}
                </div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.24 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Sparkles size={14} className="text-gold" />
                  Deep engagement
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {deepPercent == null ? "—" : `${deepPercent}%`}
                </div>
                
              </motion.div>
            </div>

            {sessionOps?.avg_dishes_per_session > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mb-6">
                <motion.div className="nac-an__card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="text-xs text-white/50 mb-2">Avg categories / session</div>
                  <div className="nac-an__stat-value text-2xl">{sessionOps.avg_categories_per_session}</div>
                </motion.div>
                <motion.div className="nac-an__card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="text-xs text-white/50 mb-2">Impression → open</div>
                  <div className="nac-an__stat-value text-2xl">{sessionOps.impression_to_open_ratio}%</div>
                </motion.div>
                <motion.div className="nac-an__card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="text-xs text-white/50 mb-2">Reopen rate</div>
                  <div className="nac-an__stat-value text-2xl">{sessionOps.reopen_rate_pct}%</div>
                </motion.div>
                <motion.div className="nac-an__card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="text-xs text-white/50 mb-2">Menu completion</div>
                  <div className="nac-an__stat-value text-2xl">{sessionOps.menu_completion_pct}%</div>
                </motion.div>
              </div>
            ) : null}

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 mb-6">
              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.26 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <PlusCircle size={14} className="text-gold" />
                  Add-on conversion
                </div>
                <div className="nac-an__stat-value text-3xl">{addOnConversionRate}%</div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.28 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Activity size={14} className="text-gold" />
                  Modal engagement
                </div>
                <div className="nac-an__stat-value text-3xl">{modalEngagementRate}%</div>
                
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
              >
                <div className="flex items-center gap-2 text-xs text-white/50 mb-3">
                  <Users size={14} className="text-gold" />
                  Returning sessions
                </div>
                <div className="nac-an__stat-value text-3xl">
                  {returningPercent == null ? "—" : `${returningPercent}%`}
                </div>
                
              </motion.div>
            </div>

            {topSearches.length > 0 && (
              <motion.div
                className="nac-an__card mb-6"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.32 }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <Search size={18} className="text-gold" />
                  <h3 className="text-base font-semibold">Most searched keywords</h3>
                </div>
                <p className="text-sm text-white/50 mb-2">Top 10 search queries</p>
                <div className="nac-an__list">
                  {topSearches.map((row, i) => (
                    <div className="nac-an__row" key={row.query}>
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="nac-an__row-rank">{i + 1}</span>
                        <span className="text-sm font-medium truncate">&ldquo;{row.query}&rdquo;</span>
                      </div>
                      <span className="text-gold text-sm shrink-0">{row.count}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            <div className="grid gap-5 lg:grid-cols-2 mb-6">
              <motion.div
                className="nac-an__card lg:col-span-2"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12 }}
              >
                <div className="flex items-center justify-between mb-1">
                  <h3 className="text-base font-semibold">
                    {hourlyGranularity === "day" ? "Daily activity" : "Hourly activity"}
                  </h3>
                  <span className="text-xs text-white/45">
                    {rangeExportLabel(filters?.selectedRange || "today")}
                  </span>
                </div>
                <p className="text-sm text-white/50 mb-2">
                  {hourlyGranularity === "day"
                    ? "Event volume by day (aggregated)"
                    : "Event volume by hour"}
                </p>
                <div className="nac-an__chart-wrap">
                  {hourlyData.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-white/40">
                      No events in the last 24 hours
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={hourlyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: CHART_MUTED, fontSize: 10 }}
                          interval="preserveStartEnd"
                          angle={-35}
                          textAnchor="end"
                          height={70}
                        />
                        <YAxis tick={{ fill: CHART_MUTED, fontSize: 11 }} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="count" radius={[8, 8, 0, 0]} fill={CHART_GOLD} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.16 }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <Languages size={18} className="text-gold" />
                  <h3 className="text-base font-semibold">Language usage</h3>
                </div>
                <p className="text-sm text-white/50 mb-2">English vs Arabic split</p>
                <div className="nac-an__chart-wrap" style={{ height: 240 }}>
                  {langChartData.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-white/40">
                      No language data
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={langChartData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={58}
                          outerRadius={88}
                          paddingAngle={2}
                        >
                          {langChartData.map((_, i) => (
                            <Cell key={i} fill={pieColors[i % pieColors.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend
                          wrapperStyle={{ fontSize: "12px", color: CHART_MUTED }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <BarChart3 size={18} className="text-gold" />
                  <h3 className="text-base font-semibold">Event type counts</h3>
                </div>
                <p className="text-sm text-white/50 mb-2">Events by type</p>
                <div className="nac-an__chart-wrap" style={{ height: 260 }}>
                  {eventTypeData.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-white/40">
                      No events
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        layout="vertical"
                        data={eventTypeData}
                        margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                        <XAxis type="number" tick={{ fill: CHART_MUTED, fontSize: 11 }} allowDecimals={false} />
                        <YAxis
                          type="category"
                          dataKey="type"
                          width={120}
                          tick={{ fill: CHART_MUTED, fontSize: 10 }}
                        />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="count" radius={[0, 6, 6, 0]} fill={CHART_TEAL} barSize={14} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </motion.div>
            </div>

            {(roleChartData.length > 0 || branchChartData.length > 0) && (
              <div className="grid gap-5 lg:grid-cols-2 mb-6">
                {roleChartData.length > 0 && (
                  <motion.div className="nac-an__card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                    <h3 className="text-base font-semibold mb-1">Role breakdown</h3>
                    <p className="text-sm text-white/50 mb-2">Events by staff role</p>
                    <div className="nac-an__list">
                      {roleChartData.map((row) => (
                        <div className="nac-an__row" key={row.name}>
                          <span className="text-sm capitalize">{row.name}</span>
                          <span className="text-gold text-sm">{row.value.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
                {branchChartData.length > 0 && (
                  <motion.div className="nac-an__card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                    <h3 className="text-base font-semibold mb-1">Branch breakdown</h3>
                    <p className="text-sm text-white/50 mb-2">Events by branch</p>
                    <div className="nac-an__list">
                      {branchChartData.map((row) => (
                        <div className="nac-an__row" key={row.name}>
                          <span className="text-sm capitalize">{row.name}</span>
                          <span className="text-gold text-sm">{row.value.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-3 mb-6">
              <motion.div className="nac-an__card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                <h3 className="text-base font-semibold mb-1">Menu depth</h3>
                <p className="text-sm text-white/50 mb-2">Engagement signals</p>
                <ul className="text-sm text-white/70 space-y-1.5 list-none p-0 m-0">
                  <li>Drinks vs food opens: {aggregates.drinks_vs_food_pct ?? 0}% drinks</li>
                  <li>Scroll depth events: {aggregates.scroll_depth_events ?? 0}</li>
                  <li>Time spent events: {aggregates.time_spent_events ?? 0}</li>
                </ul>
              </motion.div>
              <motion.div className="nac-an__card lg:col-span-2" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                <h3 className="text-base font-semibold mb-1">Menu tab engagement</h3>
                <p className="text-sm text-white/50 mb-2">Dinner · Desserts · Drinks</p>
                <div className="nac-an__list">
                  {(aggregates.menu_tab_engagement || []).length === 0 ? (
                    <p className="text-sm text-white/40">No tab opens yet</p>
                  ) : (
                    aggregates.menu_tab_engagement.map((row) => (
                      <div className="nac-an__row" key={`${row.host}-${row.tab}`}>
                        <span className="text-sm font-medium truncate">
                          {formatCategoryId(row.host)} → {formatCategoryId(row.tab)}
                        </span>
                        <span className="text-gold text-sm shrink-0">{row.opens}</span>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </div>

            <motion.div className="grid gap-5 lg:grid-cols-2 mb-6">
              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22 }}
              >
                <h3 className="text-base font-semibold mb-1">Top viewed items</h3>
                <p className="text-sm text-white/50 mb-2">Most opened dishes</p>
                <div className="nac-an__list">
                  {(aggregates.top_items || []).length === 0 ? (
                    <p className="text-sm text-white/40">No item views yet</p>
                  ) : (
                    aggregates.top_items.map((row, i) => (
                      <div className="nac-an__row" key={row.name}>
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="nac-an__row-rank">{i + 1}</span>
                          <span className="text-sm font-medium truncate">{row.name}</span>
                        </div>
                        <span className="text-gold text-sm shrink-0">{row.opens}</span>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>

              <motion.div
                className="nac-an__card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.26 }}
              >
                <h3 className="text-base font-semibold mb-1">Top categories</h3>
                <p className="text-sm text-white/50 mb-2">Most browsed sections</p>
                <div className="nac-an__list">
                  {(aggregates.top_categories || []).length === 0 ? (
                    <p className="text-sm text-white/40">No category opens yet</p>
                  ) : (
                    aggregates.top_categories.map((row, i) => (
                      <div className="nac-an__row" key={row.id}>
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="nac-an__row-rank">{i + 1}</span>
                          <span className="text-sm font-medium truncate">
                            {formatCategoryId(row.id)}
                          </span>
                        </div>
                        <span className="text-gold text-sm shrink-0">{row.opens}</span>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </motion.div>

            <motion.div
              className="nac-an__card mb-6"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.27 }}
            >
              <h3 className="text-base font-semibold mb-1">Top add-ons</h3>
              <p className="text-sm text-white/50 mb-2">Most clicked add-ons</p>
              <div className="nac-an__list">
                {topAddons.length === 0 ? (
                  <p className="text-sm text-white/40">No add-on clicks with a name yet</p>
                ) : (
                  topAddons.map((row, i) => (
                    <div className="nac-an__row" key={row.name}>
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="nac-an__row-rank">{i + 1}</span>
                        <span className="text-sm font-medium truncate">{row.name}</span>
                      </div>
                      <span className="text-gold text-sm shrink-0">{row.clicks}</span>
                    </div>
                  ))
                )}
              </div>
            </motion.div>

            <motion.div
              className="nac-an__card"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.29 }}
            >
              <h3 className="text-base font-semibold mb-1">Recent activity</h3>
              <p className="text-sm text-white/50 mb-2">Latest guest interactions</p>
              <div className="nac-an__feed">
                {feed.length === 0 ? (
                  <p className="text-sm text-white/40">No rows returned</p>
                ) : (
                  feed.map((row) => (
                    <div className="nac-an__feed-item" key={row.id}>
                      <div className="nac-an__feed-type">{row.event_type}</div>
                      <div className="text-white/80">
                        {row.item_name_en && (
                          <span className="font-medium">{row.item_name_en}</span>
                        )}
                        {row.category_id && (
                          <span className="text-white/50">
                            {row.item_name_en ? " · " : ""}
                            {formatCategoryId(row.category_id)}
                          </span>
                        )}
                        {row.search_query && (
                          <span className="text-white/50">
                            {" "}
                            · search: &ldquo;{row.search_query}&rdquo;
                          </span>
                        )}
                        {row.add_on_name && (
                          <span className="text-white/50"> · add-on: {row.add_on_name}</span>
                        )}
                      </div>
                      <div className="text-xs text-white/35 mt-1">
                        {row.language && `${row.language.toUpperCase()} · `}
                        {row.created_at &&
                          new Date(row.created_at).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </div>
    </div>
  );
}

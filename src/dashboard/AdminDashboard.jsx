import {sopReviewAllowed} from "../restaurant/unification/operationalSop";
import TrainingReviewPanel from "./components/TrainingReviewPanel";
import { trainingReviewAllowed, toggleReviewSection } from "../restaurant/unification/trainingReview";
import DemoEvidencePanel from "./components/DemoEvidencePanel";
import PresentationTourPanel from "./components/PresentationTourPanel";
import { presentationTourAllowed } from "../restaurant/unification/presentationTour";
import RehearsalIntelligence from "./components/RehearsalIntelligence";
import { rehearsalQuestions } from "../restaurant/unification/rehearsalIntelligence";
import { advanceDemo, createDemoRun, demoEvidenceAllowed } from "../restaurant/unification/demoEvidence";
import React, { useState, useEffect, useCallback, useMemo, Suspense, lazy } from "react";
import { motion, MotionConfig } from "framer-motion";
import {
  LayoutDashboard,
  Utensils,
  UtensilsCrossed,
  Store,
  Star,
  Settings,
  RefreshCw,
  Brain,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  Package,
  FileDown,
  Printer,
  Landmark,
  CalendarRange,
} from "lucide-react";
import useCollapsibleSidebar from "./hooks/useCollapsibleSidebar";
import useKeepAliveNav from "./hooks/useKeepAliveNav";
import { SIDEBAR_EVENTS, SIDEBAR_KEYS } from "../lib/sidebarPrefs";
import { isEditableTarget, isModKey } from "../lib/menuInteraction/platform";
import { isSupabaseConfigured } from "../lib/supabase";
import { isAdminPlatformMode } from "../lib/platformMode";
import { completeDriveOAuth } from "../lib/askNacVaultApi";
import {
  clearDriveOAuthPending,
  hasPendingDriveOAuth,
  isDriveOAuthCallback,
  parseDriveOAuthCallback,
  readDriveOAuthPending,
} from "../lib/driveOAuthCallback";
import { useMenuBiDashboard } from "./hooks/useMenuBiDashboard";
import { useOperationalDashboard } from "./hooks/useOperationalDashboard";
import { PlatformFiltersProvider, usePlatformFilters } from "./context/PlatformFiltersContext";
import { ActiveViewProvider } from "./context/ActiveViewContext";
import { RbacProvider, RbacBranchConstraint, useRbac } from "./context/RbacContext";
import { resolveOverviewCommercialBranch } from "./utils/overviewCommercialBranch";
import AccessDeniedPanel from "./components/AccessDeniedPanel";
import GlobalFilterBar from "./components/GlobalFilterBar";
import AdminBootShell from "./components/AdminBootShell";
import AdminShellChrome from "./components/AdminShellChrome";
import MobileAdminNav from "./components/MobileAdminNav";
import NacActionPresenter from "./components/NacActionPresenter";
import { isScrollableView, OVERVIEW_TABS, adminViewFromLocation, shellNavItems, syncAdminViewLocation } from "./navigation";
import { restaurantAdminSectionEnabled } from "../restaurant/adminSection";
import { isProductionHost } from "../restaurant/stagingMode";
import { nacStagingEnabled, STAGING_LABEL, stagingPinEntryRequested } from "../restaurant/stagingMode";
import { isUnifiedOverviewEnabled } from "./config/unifiedOverview";
import { useMobileIntelligenceLayout } from "./hooks/useMobileIntelligenceLayout";
import { useAdminTheme } from "./theme/adminTheme";
import HubTabs from "./components/HubTabs";
import MenuEditorAuth from "./components/MenuEditorAuth";
import NacAnalyticsSignIn from "./components/NacAnalyticsSignIn";
import NacPlatformAccessGate from "./components/NacPlatformAccessGate";
import { usePlatformSession } from "./hooks/usePlatformSession";
import { formatSupabaseSetupMessage, platformSessionIdentity, validateRbacUsersEnv } from "../lib/platformAuth";
import { CATEGORY_NAMES, formatDuration, exportCSV } from "./utils/formatters";
import { rangeToHours } from "./utils/rangeState";
import {
  buildHourlyChartData,
  buildHourlyDebugPayload,
  publishHourlyPipelineDebug,
} from "./utils/hourlyPipeline";
import { generateInsights } from "./utils/insights";
import { filterCustomerFacingCategories } from "../lib/customerFacingAnalytics";
import { filterDisplayInsights } from "../lib/operationalMetricsIntegrity";
import { generateOperationalDashboardInsights } from "./utils/operationalInsightsIntegrity";
import { markBoot } from "../lib/bootTelemetry";
import { recordViewPerf } from "../lib/viewPerf";
import { NAC_ADMIN_NAVIGATE_EVENT } from "./lib/adminNavigate";
import "./styles/admin-dashboard.css";
import "./styles/platform-os.css";
import "./theme/enterpriseDesignSystem.css";
import "./styles/settings-view.css";
import "../staff.css";

const AnalyticsDashboard = lazy(() => import("./AnalyticsDashboard"));
const IntelligenceHub = lazy(() => import("./views/IntelligenceHub"));
const ReviewsHub = lazy(() => import("./views/ReviewsHub"));
const BranchesView = lazy(() => import("./views/BranchesView"));
const SettingsView = lazy(() => import("./views/SettingsView"));
const MenuManager = lazy(() => import("./MenuManager"));
const FoodBibleOsView = lazy(() => import("./views/FoodBibleOsView"));
const InventoryApp = lazy(() => import("../inventory/InventoryApp"));
const RestaurantSim = lazy(() => import("../restaurant/RestaurantSim"));
const ExportCenter = lazy(() => import("./exportCenter/ExportCenter"));
const PrintCenterView = lazy(() => import("./components/PrintCenterView"));
const WeeklyReportsView = lazy(() => import("./views/WeeklyReportsView"));
const FinanceCenterView = lazy(() => import("./views/FinanceCenterView"));
const OperationalDashboard = lazy(() => import("./views/OperationalDashboard"));
const LegacyOverviewPanel = lazy(() => import("./views/LegacyOverviewPanel"));

const VIEW_PREFETCHERS = {
  intelligence: () => import("./views/IntelligenceHub"),
  reviews: () => import("./views/ReviewsHub"),
  menu: () => import("./MenuManager"),
  "food-bible": () => import("./views/FoodBibleOsView"),
  inventory: () => import("../inventory/InventoryApp"),
  branches: () => import("./views/BranchesView"),
  "print-center": () => import("./components/PrintCenterView"),
  "weekly-reports": () => import("./views/WeeklyReportsView"),
  finance: () => import("./views/FinanceCenterView"),
  settings: () => import("./views/SettingsView"),
};

const handledDriveOAuthCodes = new Set();
const driveOAuthInflight = new Map();
let driveOAuthSessionReturnView = "";
let driveOAuthSessionBanner = null;

const NAV_ICONS = {
  overview: LayoutDashboard,
  intelligence: Brain,
  reviews: Star,
  reports: FileDown,
  "weekly-reports": CalendarRange,
  finance: Landmark,
  "print-center": Printer,
  menu: UtensilsCrossed,
  restaurant: Utensils,
  "food-bible": BookOpen,
  inventory: Package,
  branches: Store,
  settings: Settings,
};

function ViewFallback({ label }) {
  return (
    <motion.div
      className="nac-bi-loading"
      style={{ minHeight: 200, display: "flex", alignItems: "center", justifyContent: "center" }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <RefreshCw size={20} className="nac-bi-spin" />
      <span style={{ marginLeft: 8 }}>{label}</span>
    </motion.div>
  );
}

function ev(byType, key) {
  return Number(byType?.[key]) || 0;
}

export default function AdminDashboard(props) {
  const { session, checked: authChecked, issue: authIssue } = usePlatformSession();
  const rbacEnv = useMemo(() => validateRbacUsersEnv(), []);

  useEffect(() => {
    markBoot("admin_dashboard_mount");
  }, []);

  if (isAdminPlatformMode()) {
    if (!authChecked) {
      return (
        <>
          <AdminBootShell message="Restoring your session…" />
          <NacActionPresenter />
        </>
      );
    }
    if (!isSupabaseConfigured() && !(session?.access_token?.includes(".") && restaurantAdminSectionEnabled())) {
      return (
        <>
          <NacAnalyticsSignIn
            kicker="NAC Hospitality OS"
            title="NAC Hospitality OS"
            subtitle={formatSupabaseSetupMessage()}
          />
          <NacActionPresenter />
        </>
      );
    }
    if (!session && stagingPinEntryRequested(window.location.hostname, window.location.search) && restaurantAdminSectionEnabled()) {
      return (
        <Suspense fallback={<ViewFallback label="Opening Restaurant…" />}>
          <RestaurantSim databaseMode platformAuth />
        </Suspense>
      );
    }
    if (!session) {
      return (
        <>
          <NacAnalyticsSignIn
            kicker="NAC Hospitality OS"
            title="Sign in"
            subtitle="Sign in with your NAC staff account"
            sessionIssue={authIssue}
          />
          <NacActionPresenter />
        </>
      );
    }
  }

  return (
    <>
    <PlatformFiltersProvider key={platformSessionIdentity(session) || "signed-out"}>
      <RbacProvider session={session}>
        <AdminDashboardContent
          {...props}
          session={session}
          authChecked={authChecked}
          rbacEnvInvalid={!rbacEnv.ok}
        />
      </RbacProvider>
    </PlatformFiltersProvider>
    <NacActionPresenter />
    </>
  );
}

function AdminDashboardContent({ onBack, session = null, authChecked = true, rbacEnvInvalid = false }) {
  const {
    activeView: adminView,
    setActiveView: setAdminView,
    schedulePrefetch,
    cancelPrefetch,
  } = useKeepAliveNav(
    readDriveOAuthPending()?.returnView
      || adminViewFromLocation("overview", { restaurantSection: restaurantAdminSectionEnabled() }),
  );
  const {
    collapsed: globalSidebarCollapsed,
    toggle: toggleGlobalSidebar,
  } = useCollapsibleSidebar(SIDEBAR_KEYS.global, {
    toggleEvent: SIDEBAR_EVENTS.globalToggle,
  });

  useEffect(() => {
    if (adminView !== "restaurant" || globalSidebarCollapsed) return undefined;
    toggleGlobalSidebar();
    return undefined;
  }, [adminView]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (isEditableTarget(event.target)) return;
      if (isModKey(event) && event.key.toLowerCase() === "b" && !event.shiftKey) {
        event.preventDefault();
        toggleGlobalSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleGlobalSidebar]);

  const { theme } = useAdminTheme();
  const unifiedOverview = isUnifiedOverviewEnabled();
  const [overviewTab, setOverviewTab] = useState("operations");
  const [driveOAuthBanner, setDriveOAuthBanner] = useState(driveOAuthSessionBanner);
  const rbac = useRbac();

  useEffect(() => {
    if (!driveOAuthBanner || driveOAuthBanner.kind !== "success") return undefined;
    const timer = window.setTimeout(() => {
      driveOAuthSessionBanner = null;
      setDriveOAuthBanner(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [driveOAuthBanner]);

  useEffect(() => {
    if (!session?.access_token || typeof window === "undefined") return undefined;

    const pathname = window.location.pathname;
    const search = window.location.search;
    const pending = readDriveOAuthPending();
    const callback = isDriveOAuthCallback({
      pathname,
      search,
      hasPending: hasPendingDriveOAuth(),
    });
    if (!callback && !driveOAuthInflight.size) {
      if (driveOAuthSessionBanner) setDriveOAuthBanner(driveOAuthSessionBanner);
      return undefined;
    }

    const parsed = parseDriveOAuthCallback({ search });
    const returnView = pending?.returnView
      || driveOAuthSessionReturnView
      || adminViewFromLocation("overview", { restaurantSection: restaurantAdminSectionEnabled() });
    driveOAuthSessionReturnView = returnView;
    if (pending) clearDriveOAuthPending();
    if (callback || pending) {
      setAdminView(returnView);
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}?view=${encodeURIComponent(returnView)}`,
      );
    } else if (driveOAuthSessionReturnView) {
      setAdminView(driveOAuthSessionReturnView);
    }

    const applyBanner = (banner) => {
      driveOAuthSessionBanner = banner;
      setDriveOAuthBanner(banner);
    };

    if (parsed.error) {
      const errorKey = `error:${parsed.error}:${parsed.state || ""}`;
      if (!handledDriveOAuthCodes.has(errorKey)) {
        handledDriveOAuthCodes.add(errorKey);
        applyBanner({ kind: "error", message: "Google Drive reconnect was cancelled." });
      } else if (driveOAuthSessionBanner) {
        setDriveOAuthBanner(driveOAuthSessionBanner);
      }
      return undefined;
    }

    const code = parsed.code || [...driveOAuthInflight.keys()][0] || "";
    if (!code) {
      if (driveOAuthSessionBanner) setDriveOAuthBanner(driveOAuthSessionBanner);
      return undefined;
    }

    let cancelled = false;
    const finish = (result) => {
      if (cancelled) return;
      const banner = result?.ok
        ? {
            kind: "success",
            message: result.googleAccountEmail
              ? `Google Drive connected: ${result.googleAccountEmail}`
              : "Google Drive connected.",
          }
        : {
            kind: "error",
            message: result?.error || "Google Drive reconnect failed.",
          };
      applyBanner(banner);
      window.dispatchEvent(new CustomEvent("nac:drive-oauth-complete", { detail: result }));
    };

    if (driveOAuthInflight.has(code)) {
      driveOAuthInflight.get(code).then(finish);
      return () => {
        cancelled = true;
      };
    }

    if (handledDriveOAuthCodes.has(code)) {
      if (driveOAuthSessionBanner) setDriveOAuthBanner(driveOAuthSessionBanner);
      return undefined;
    }

    handledDriveOAuthCodes.add(code);
    const request = completeDriveOAuth(session, {
      code,
      redirectUri: `${window.location.origin}${window.location.pathname}`,
    })
      .catch(() => ({ ok: false, error: "Google Drive reconnect failed." }))
      .then((result) => {
        driveOAuthInflight.delete(code);
        driveOAuthSessionBanner = result?.ok
          ? {
              kind: "success",
              message: result.googleAccountEmail
                ? `Google Drive connected: ${result.googleAccountEmail}`
                : "Google Drive connected.",
            }
          : {
              kind: "error",
              message: result?.error || "Google Drive reconnect failed.",
            };
        return result;
      });
    driveOAuthInflight.set(code, request);
    request.then(finish);

    return () => {
      cancelled = true;
    };
  }, [session, setAdminView]);

  const filters = usePlatformFilters();
  const liveMode = filters.liveMode;
  const overviewActive = adminView === "overview";

  const canAccessNav = rbac.canAccessNav;
  // Rehearsal state is memory-only, separate from service and historical records.
  const [demoRun, setDemoRun] = useState(null);
  const [showGuidedIntelligence, setShowGuidedIntelligence] = useState(true);
  const [trainingReviewed, setTrainingReviewed] = useState({});
  const [tourStep, setTourStep] = useState(0);
  const [tourBarVisible, setTourBarVisible] = useState(false);
  const currentHost = typeof window === "undefined" ? "" : window.location.hostname;
  const demoContext = {
    hostname: currentHost,
    search: typeof window === "undefined" ? "" : window.location.search,
    production: isProductionHost(currentHost),
    profile: rbac.profile, view: adminView, canAccessNav,
  };
  const demoAllowed = demoEvidenceAllowed(demoContext);
  const trainingAllowed = trainingReviewAllowed(demoContext);
  const tourAllowed = presentationTourAllowed(demoContext);
  const guidedAvailable = demoAllowed && !!demoRun && rehearsalQuestions(demoContext).length > 0;
  const guidedMode = guidedAvailable && showGuidedIntelligence;
  useEffect(() => {
    if (demoAllowed) setDemoRun(run => run || createDemoRun());
  }, [demoAllowed]);
  const restaurantSection = restaurantAdminSectionEnabled();
  const visibleNav = useMemo(
    () => shellNavItems({ restaurantSection }).filter((item) => (
      item.id === "restaurant" ? restaurantSection && canAccessNav("restaurant") : canAccessNav(item.id)
    )),
    [canAccessNav, restaurantSection],
  );

  useEffect(() => {
    if (rbac.profile?.assignmentPending) return;
    if (!visibleNav.length) return;
    const allowed = adminView === "restaurant"
      ? restaurantSection && canAccessNav("restaurant")
      : canAccessNav(adminView);
    if (!allowed) {
      setAdminView(visibleNav[0].id);
    }
  }, [adminView, canAccessNav, restaurantSection, visibleNav, setAdminView, rbac.profile?.assignmentPending]);

  useEffect(() => {
    syncAdminViewLocation(adminView);
  }, [adminView]);

  useEffect(() => {
    const onNavigate = (event) => {
      const viewId = event?.detail?.viewId;
      if (viewId && canAccessNav(viewId)) setAdminView(viewId);
    };
    window.addEventListener(NAC_ADMIN_NAVIGATE_EVENT, onNavigate);
    return () => window.removeEventListener(NAC_ADMIN_NAVIGATE_EVENT, onNavigate);
  }, [canAccessNav, setAdminView]);

  const configured = isSupabaseConfigured();

  // Active-only: inactive views unmount at the shell — do not fetch while hidden.
  const menuBi = useMenuBiDashboard({
    enabled: Boolean(session) && overviewActive && !unifiedOverview,
    refreshIntervalMs: liveMode && session && overviewActive ? 30000 : 0,
    source: "AdminDashboard",
  });

  const operationalBi = useOperationalDashboard({
    enabled: Boolean(session) && overviewActive && unifiedOverview,
    refreshIntervalMs: liveMode && session && overviewActive ? 30000 : 0,
    source: "AdminDashboard",
  });

  const dashboardLoader = unifiedOverview ? operationalBi : menuBi;
  const {
    data,
    loading,
    error,
    platformStatus,
    operationalTrust,
    reload: loadDashboard,
  } = dashboardLoader;

  useEffect(() => {
    if (data) markBoot("overview_tier1_ready");
  }, [data]);

  useEffect(() => {
    if (!session) return undefined;
    if (adminView === "overview" && !data) return undefined;
    const branch = resolveOverviewCommercialBranch(filters?.branch, rbac.profile);
    if (!branch) return undefined;
    const run = () => {
      import("./services/dashboardPrefetch")
        .then((mod) => mod.prefetchManagementSnapshots({
          branchId: branch,
          profile: rbac.profile,
          includeWeekly: adminView === "weekly-reports" || adminView === "finance",
        }))
        .catch(() => {});
    };
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(run, { timeout: 1200 })
      : window.setTimeout(run, 250);
    return () => {
      if (window.cancelIdleCallback && window.requestIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [session, filters?.branch, rbac.profile, adminView, data]);

  useEffect(() => {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    const raf = requestAnimationFrame(() => {
      const overview = typeof window !== "undefined" ? window.__NAC_OVERVIEW_PERF__ : null;
      recordViewPerf({
        view: adminView,
        branch: filters?.branch || null,
        firstUsefulMs: Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - started),
        coreSettleMs: overview?.unifiedMs || null,
        slowestRequestName: overview?.biMs >= (overview?.unifiedMs || 0) ? "get_bi_dashboard" : "unified_overview",
        slowestRequestMs: overview?.biMs || overview?.unifiedMs || null,
        timeoutCount: overview?.sessionTimedOut ? 1 : 0,
        failed: Boolean(error),
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [adminView, filters?.branch, error]);

  // Prefetch AFTER Overview Tier-1 — never compete with cold-boot RPCs / parse.
  // Heavy hubs (Menu / Intelligence) are last; Settings/Reviews are cheaper.
  useEffect(() => {
    if (!overviewActive || loading) return undefined;
    if (!data && session) return undefined;
    let cancelled = false;
    const timers = [];
    const schedule = (id, delay) => {
      const fn = VIEW_PREFETCHERS[id];
      if (!fn) return;
      timers.push(
        window.setTimeout(() => {
          if (cancelled) return;
          schedulePrefetch(id, fn, 0);
        }, delay),
      );
    };
    const start = () => {
      if (cancelled) return;
      const idle = (cb) =>
        typeof window.requestIdleCallback === "function"
          ? window.requestIdleCallback(cb, { timeout: 4000 })
          : window.setTimeout(cb, 500);
      idle(() => {
        schedule("settings", 0);
        schedule("reviews", 2000);
        schedule("branches", 4000);
        schedule("intelligence", 8000);
        schedule("menu", 12000);
      });
    };
    timers.push(window.setTimeout(start, 2500));
    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [overviewActive, loading, data, session, schedulePrefetch]);

  // Derived metrics
  const totalEvents = Number(data?.total_events) || 0;
  const totalSessions = Number(data?.total_sessions) || 0;
  const byType = data?.by_event_type || {};
  const funnel = data?.funnel || {};
  const itemOpenCount = ev(byType, "item_open");
  const qrSessionStarts =
    Number(funnel.qr_scans) || totalSessions || ev(byType, "qr_session_start");
  const addOnClickCount = ev(byType, "add_on_click");
  // categoryOpenCount available for future use via ev(byType, "category_open")

  const byLanguage = data?.by_language || {};
  const arCount = Number(byLanguage.ar) || 0;
  const enCount = Number(byLanguage.en) || 0;
  const totalLangEvents = arCount + enCount;
  const arabicPct = totalLangEvents > 0 ? Math.round((arCount / totalLangEvents) * 100) : 0;
  const englishPct = totalLangEvents > 0 ? 100 - arabicPct : 0;

  const topItem = (data?.top_items || [])[0];
  const topCategory = (data?.top_categories || [])[0];
  const topAddonPairs = data?.top_addon_pairs || [];
  const topAddon = topAddonPairs[0];
  const topItems = useMemo(() => data?.top_items || [], [data]);
  const topCategories = useMemo(
    () => filterCustomerFacingCategories(data?.top_categories || []),
    [data?.top_categories],
  );
  const topSearches = data?.top_searches || [];

  const avgTimeSpent = Number(data?.avg_time_spent) || 0;
  const bounceSessions = Number(data?.bounce_sessions) || 0;
  const deepSessions = Number(data?.deep_sessions) || 0;
  const bouncePct = totalSessions > 0 ? Math.round((bounceSessions / totalSessions) * 100) : 0;
  const deepPct = totalSessions > 0 ? Math.round((deepSessions / totalSessions) * 100) : 0;
  const addOnRate = itemOpenCount > 0 ? ((addOnClickCount / itemOpenCount) * 100).toFixed(1) : "0";
  const returningSessions = Number(data?.returning_sessions) || 0;
  const returningPct = qrSessionStarts > 0 ? Math.round((returningSessions / qrSessionStarts) * 100) : 0;

  const hourlyHours = filters?.timeRangeHours ?? rangeToHours(filters?.selectedRange || "today");
  const hourlyChart = useMemo(
    () => buildHourlyChartData(data?.by_hour || [], hourlyHours),
    [data?.by_hour, hourlyHours],
  );
  const hourlyGranularity = hourlyChart.granularity;
  const hourlyData = hourlyChart.rows;

  useEffect(() => {
    if (!data?.by_hour) return;
    publishHourlyPipelineDebug(
      buildHourlyDebugPayload({
        hours: hourlyHours,
        selectedRange: filters?.selectedRange,
        branch: filters?.branch,
        source: "AdminDashboard",
        byHourRaw: data.by_hour,
        byHourNormalized: data.by_hour,
        chartRows: hourlyData,
      }),
    );
  }, [data?.by_hour, hourlyData, hourlyHours, filters?.selectedRange, filters?.branch]);

  // Session quality, dead zones, lost searches, executive data
  const sessionQuality = data?.session_quality || {};
  const sessionDiagnostics = data?.session_diagnostics || null;
  const deadZones = data?.dead_zones || [];
  const lostSearches = data?.lost_searches || [];
  const langBehavior = data?.lang_behavior || {};
  const strongestHour = data?.strongest_hour;
  // topConvertingCat available via data?.top_converting_category

  const insights = useMemo(() => {
    if (!data) return [];
    if (unifiedOverview) return [];
    const fromOps = filterDisplayInsights(generateOperationalDashboardInsights(data));
    if (fromOps.length > 0) return fromOps;
    return generateInsights(data);
  }, [data, unifiedOverview]);

  const handleExport = useCallback(() => {
    if (!data) return;
    const headers = ["Metric", "Value"];
    const rows = [
      ["Total Events", totalEvents],
      ["Total Sessions", totalSessions],
      ["QR Sessions", qrSessionStarts],
      ["Bounce Rate", `${bouncePct}%`],
      ["Deep Engagement", `${deepPct}%`],
      ["Avg Time Spent", formatDuration(avgTimeSpent)],
      ["Add-on Conversion", `${addOnRate}%`],
      ["Arabic Usage", `${arabicPct}%`],
      ["Returning Sessions", `${returningPct}%`],
      ["Top Item", topItem?.name || "—"],
      ["Top Category", topCategory ? (CATEGORY_NAMES[topCategory.id] || topCategory.id) : "—"],
    ];
    (topItems || []).forEach((item, i) => {
      rows.push([`Top Item #${i + 1}`, `${item.name} (${item.opens})`]);
    });
    exportCSV("nac-dashboard-export.csv", headers, rows);
  }, [data, totalEvents, totalSessions, qrSessionStarts, bouncePct, deepPct, avgTimeSpent, addOnRate, arabicPct, returningPct, topItem, topCategory, topItems]);

  const needsAuth = configured && !session && !isAdminPlatformMode();

  const scrollable = guidedMode || isScrollableView(adminView);
  const isMobileIntelligence = useMobileIntelligenceLayout();
  const intelligenceFullscreen = isMobileIntelligence && adminView === "intelligence" && !guidedMode;
  const isMenuPage = adminView === "menu" || adminView === "menu-manager";

  if (isAdminPlatformMode() && session && rbac.profile?.assignmentPending) {
    return <p data-testid="rbac-checking">Checking NAC OS access…</p>;
  }

  if (isAdminPlatformMode() && session && rbac.profile?.unmapped) {
    return <NacPlatformAccessGate email={rbac.profile.email} />;
  }

  return (
    <MotionConfig reducedMotion="user">
    <ActiveViewProvider activeView={adminView}>
    <motion.div
      className={`admin-shell ${intelligenceFullscreen ? "admin-shell--intelligence-fullscreen" : ""} ${globalSidebarCollapsed ? "admin-shell--nav-collapsed" : ""} ${isMenuPage ? "admin-shell--menu-page" : ""} ${adminView === "restaurant" ? "admin-shell--restaurant-workspace" : ""}`.trim()}
      data-theme={theme}
      style={scrollable && !intelligenceFullscreen ? { overflow: "auto", minHeight: "100vh" } : undefined}
    >
      <RbacBranchConstraint activeView={adminView} />
      {nacStagingEnabled() && <p data-testid="staging-banner">{STAGING_LABEL} — this build cannot write to production.</p>}
      {isMobileIntelligence ? (
        <nav className="nac-mobile-staff" aria-label="Staff shortcuts">
          <select aria-label="Go to workspace" value={adminView} onChange={(event) => setAdminView(event.target.value)}>
            {visibleNav.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
          {canAccessNav("menu") ? (
            <button
              type="button"
              data-testid="mobile-menu-manager"
              aria-current={adminView === "menu" ? "page" : undefined}
              onClick={() => setAdminView("menu")}
            >
              Menu Manager
            </button>
          ) : null}
          {canAccessNav("intelligence") ? (
            <button
              type="button"
              data-testid="mobile-nac-ai"
              aria-current={adminView === "intelligence" ? "page" : undefined}
              onClick={() => setAdminView("intelligence")}
            >
              NAC AI
            </button>
          ) : null}
        </nav>
      ) : null}
      <div className="admin-bg-glow" />

      {!intelligenceFullscreen ? (
      <aside
        className={`admin-sidebar ${globalSidebarCollapsed ? "is-collapsed" : ""}`}
        data-testid="global-app-sidebar"
        aria-label="Primary navigation"
        data-collapsed={globalSidebarCollapsed ? "true" : "false"}
      >
        <div>
          <div className="sidebar-header-row">
            <p className="sidebar-logo" title="NAC HOSPITALITY OS">
              {globalSidebarCollapsed ? "NAC" : "NAC HOSPITALITY OS"}
            </p>
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={toggleGlobalSidebar}
              aria-label={globalSidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
              aria-controls="nac-global-sidebar-menu"
              aria-expanded={!globalSidebarCollapsed}
              data-testid="global-sidebar-toggle"
              title={globalSidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            >
              {globalSidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
          <div className="sidebar-menu" id="nac-global-sidebar-menu">
            {visibleNav.map((item) => {
              const Icon = NAV_ICONS[item.id];
              const isActive = adminView === item.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  className={`sidebar-item ${isActive ? "active" : ""}`}
                  whileHover={globalSidebarCollapsed ? undefined : { x: 1 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setAdminView(item.id)}
                  onMouseEnter={() => {
                    const prefetch = VIEW_PREFETCHERS[item.id];
                    if (prefetch) schedulePrefetch(item.id, prefetch);
                  }}
                  onFocus={() => {
                    const prefetch = VIEW_PREFETCHERS[item.id];
                    if (prefetch) schedulePrefetch(item.id, prefetch, 60);
                  }}
                  onMouseLeave={() => cancelPrefetch(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  aria-current={isActive ? "page" : undefined}
                  data-nav-id={item.id}
                  data-testid={`nacos-nav-${item.id}`}
                >
                  {Icon && <Icon size={18} aria-hidden="true" />}
                  <span>{item.label}</span>
                </motion.button>
              );
            })}
          </div>
        </div>
        {!isAdminPlatformMode() && onBack && (
          <button type="button" className="admin-back" onClick={onBack} title="Back to Menu">
            {globalSidebarCollapsed ? "Back" : "Back to Menu"}
          </button>
        )}
      </aside>
      ) : null}

      {intelligenceFullscreen || !globalSidebarCollapsed ? null : (
        <button
          type="button"
          className="admin-sidebar-mobile-reveal"
          onClick={toggleGlobalSidebar}
          data-testid="global-sidebar-mobile-reveal"
          aria-label="Show navigation"
        >
          <PanelLeftOpen size={16} />
          Nav
        </button>
      )}

      <main
        className="admin-content"
        style={
          scrollable && !intelligenceFullscreen
            ? { flex: 1, minHeight: 0, overflowY: "auto", alignSelf: "stretch" }
            : undefined
        }
      >
        {session && !intelligenceFullscreen ? (
          <AdminShellChrome
            branchId={filters?.branch || "khobar"}
            enabled={Boolean(session)}
          />
        ) : null}
        {tourAllowed && adminView === "overview" && (
          <PresentationTourPanel
            stepIndex={tourStep}
            onSelectStep={setTourStep}
            canAccessNav={canAccessNav}
            onJumpToView={(targetView) => {
              if (targetView && targetView !== "overview") {
                setTourBarVisible(true);
                setAdminView(targetView);
              }
            }}
          />
        )}
        {tourAllowed && tourBarVisible && adminView !== "overview" && (
          <PresentationTourPanel
            compact
            stepIndex={tourStep}
            onSelectStep={setTourStep}
            canAccessNav={canAccessNav}
            onJumpToView={(targetView) => {
              if (targetView) setAdminView(targetView);
            }}
            onReturnOverview={() => setAdminView("overview")}
            onDismissCompact={() => setTourBarVisible(false)}
          />
        )}
        {demoAllowed && demoRun && adminView !== "intelligence" && <DemoEvidencePanel run={demoRun} view={adminView}
          onAction={action => setDemoRun(run => advanceDemo(run, action))}
          onNewRun={() => setDemoRun(createDemoRun("nac-demo-" + Date.now()))} />}
        {guidedAvailable && <div className="nac-demo-intelligence-switch"><button type="button" onClick={() => setShowGuidedIntelligence(v => !v)}>{guidedMode ? "Open connected Intelligence" : "Return to local rehearsal"}</button></div>}
        {guidedMode && <RehearsalIntelligence key={demoRun.runId} run={demoRun} context={demoContext} onNavigate={setAdminView} />}
        {trainingAllowed && <TrainingReviewPanel reviewed={trainingReviewed} showSop={sopReviewAllowed(demoContext)}
          onToggle={key => setTrainingReviewed(state => toggleReviewSection(state, key))}
          onReset={() => setTrainingReviewed({})} />}
        {adminView === "intelligence" && !guidedMode ? (
          <div className="admin-active-pane" data-testid="pane-intelligence">
            <Suspense fallback={<ViewFallback label="Opening Intelligence…" />}>
              {rbac.canAccessNav("intelligence") ? (
                <IntelligenceHub />
              ) : (
                <AccessDeniedPanel message="Intelligence access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "reviews" ? (
          <div className="admin-active-pane" data-testid="pane-reviews">
            <Suspense fallback={<ViewFallback label="Opening Reviews…" />}>
              {rbac.canAccessNav("reviews") ? (
                <ReviewsHub />
              ) : (
                <AccessDeniedPanel message="Reviews access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "reports" ? (
          <div className="admin-active-pane" data-testid="pane-reports">
            <Suspense fallback={<ViewFallback label="Opening Reports…" />}>
              {rbac.canAccessNav("reports") ? (
                <ExportCenter />
              ) : (
                <AccessDeniedPanel message="Reports access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "weekly-reports" ? (
          <div className="admin-active-pane" data-testid="pane-weekly-reports">
            <Suspense fallback={<ViewFallback label="Opening Weekly Reports…" />}>
              {rbac.canAccessNav("weekly-reports") ? (
                <WeeklyReportsView branchId={filters?.branch || "khobar"} />
              ) : (
                <AccessDeniedPanel message="Weekly Reports access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "finance" ? (
          <div className="admin-active-pane" data-testid="pane-finance">
            <Suspense fallback={<ViewFallback label="Opening Finance Center…" />}>
              {rbac.canAccessNav("finance") ? (
                <FinanceCenterView branchId={filters?.branch || "khobar"} />
              ) : (
                <AccessDeniedPanel message="Finance Center access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "print-center" ? (
          <div className="admin-active-pane" data-testid="pane-print-center">
            <Suspense fallback={<ViewFallback label="Opening Print Center…" />}>
              {rbac.canAccessNav("print-center") ? (
                <PrintCenterView branchId={filters?.branch || "khobar"} onNavigate={setAdminView} />
              ) : (
                <AccessDeniedPanel message="Print Center access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "restaurant" && restaurantSection ? (
          <div className="admin-active-pane admin-restaurant-pane" data-testid="pane-restaurant">
            <Suspense fallback={<ViewFallback label="Opening Restaurant…" />}>
              {canAccessNav("restaurant") ? (
                <RestaurantSim databaseMode={restaurantSection} platformAuth />
              ) : (
                <AccessDeniedPanel message="Restaurant service is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "menu" ? (
          <div className="admin-active-pane" data-testid="pane-menu">
            <Suspense fallback={<ViewFallback label="Opening Menu Manager…" />}>
              {rbac.canAccessNav("menu") ? (
                <MenuEditorAuth>
                  <MenuManager />
                </MenuEditorAuth>
              ) : (
                <AccessDeniedPanel message="Menu management is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "food-bible" ? (
          <div className="admin-active-pane" data-testid="pane-food-bible">
            <Suspense fallback={<ViewFallback label="Opening Food Bible…" />}>
              {rbac.canAccessNav("food-bible") ? (
                <FoodBibleOsView />
              ) : (
                <AccessDeniedPanel message="Food Bible access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "inventory" ? (
          <div className="admin-active-pane" data-testid="pane-inventory">
            <Suspense fallback={<ViewFallback label="Opening Inventory…" />}>
              {rbac.canAccessNav("inventory") ? (
                <InventoryApp embedded />
              ) : (
                <AccessDeniedPanel message="Inventory access is not enabled for your NAC OS role." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "branches" ? (
          <div className="admin-active-pane" data-testid="pane-branches">
            <Suspense fallback={<ViewFallback label="Opening Branches…" />}>
              {rbac.canAccessNav("branches") ? (
                <BranchesView />
              ) : (
                <AccessDeniedPanel message="Cross-branch network views are reserved for executive roles." />
              )}
            </Suspense>
          </div>
        ) : null}

        {adminView === "settings" ? (
          <div className="admin-active-pane" data-testid="pane-settings">
            <Suspense fallback={<ViewFallback label="Opening Settings…" />}>
              <SettingsView session={session} />
            </Suspense>
          </div>
        ) : null}

        {adminView === "overview" ? (
          <div className="admin-active-pane" data-testid="pane-overview">
          <>
            {unifiedOverview ? null : (
            <header className="nac-platform-header">
              <p className="nac-platform-kicker">NAC Hospitality OS</p>
              <h1>Overview</h1>
              <p className="nac-platform-sub">
                Operational pulse — menu, sessions, and live performance
              </p>
            </header>
            )}

            {OVERVIEW_TABS.length > 0 ? (
              <HubTabs tabs={OVERVIEW_TABS} active={overviewTab} onChange={setOverviewTab} />
            ) : null}

            {session && !unifiedOverview ? (
              <GlobalFilterBar
                variant="extended"
                onRefresh={loadDashboard}
                onExport={handleExport}
                loading={loading}
              />
            ) : null}

            {unifiedOverview ? (
              <Suspense fallback={<ViewFallback label="Loading operational dashboard…" />}>
                <OperationalDashboard
                  session={session}
                  dashboard={operationalBi}
                  active={overviewActive}
                />
              </Suspense>
            ) : overviewTab === "sessions" ? (
              <Suspense fallback={<ViewFallback label="Loading session analytics…" />}>
                <AnalyticsDashboard
                  key={`${filters.selectedRange}-${filters.timeRangeHours}-${filters.branch || "all"}-${filters.language}-${filters.shift}-${filters.eventType}-${filters.dayType}-${filters.role}`}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<ViewFallback label="Loading overview…" />}>
                <LegacyOverviewPanel
                  session={session}
                  configured={configured}
                  rbacEnvInvalid={rbacEnvInvalid}
                  needsAuth={needsAuth}
                  error={error}
                  platformStatus={platformStatus}
                  sessionDiagnostics={sessionDiagnostics}
                  operationalTrust={operationalTrust}
                  loading={loading}
                  data={data}
                  loadDashboard={loadDashboard}
                  liveMode={liveMode}
                  qrSessionStarts={qrSessionStarts}
                  totalSessions={totalSessions}
                  itemOpenCount={itemOpenCount}
                  addOnRate={addOnRate}
                  topAddon={topAddon}
                  avgTimeSpent={avgTimeSpent}
                  strongestHour={strongestHour}
                  returningPct={returningPct}
                  returningSessions={returningSessions}
                  bouncePct={bouncePct}
                  bounceSessions={bounceSessions}
                  deepPct={deepPct}
                  deepSessions={deepSessions}
                  funnel={funnel}
                  sessionQuality={sessionQuality}
                  hourlyData={hourlyData}
                  hourlyGranularity={hourlyGranularity}
                  topItems={topItems}
                  topCategories={topCategories}
                  topSearches={topSearches}
                  topAddonPairs={topAddonPairs}
                  addOnClickCount={addOnClickCount}
                  totalLangEvents={totalLangEvents}
                  englishPct={englishPct}
                  arabicPct={arabicPct}
                  enCount={enCount}
                  arCount={arCount}
                  deadZones={deadZones}
                  lostSearches={lostSearches}
                  insights={insights}
                  langBehavior={langBehavior}
                />
              </Suspense>
            )}
          </>
          </div>
        ) : null}
      </main>
      {isMobileIntelligence && !intelligenceFullscreen ? (
        <MobileAdminNav
          activeView={adminView}
          onChange={setAdminView}
          canAccessNav={canAccessNav}
        />
      ) : null}
    </motion.div>
      {driveOAuthBanner ? (
        <div
          className="nac-drive-oauth-banner"
          role="status"
          data-testid="drive-oauth-banner"
        >
          <span>{driveOAuthBanner.message}</span>
          <button
            type="button"
            className="nac-drive-oauth-banner__dismiss"
            onClick={() => {
              driveOAuthSessionBanner = null;
              setDriveOAuthBanner(null);
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </ActiveViewProvider>
    </MotionConfig>
  );
}
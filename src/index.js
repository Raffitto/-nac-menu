import "./nacBoot";
import "./lib/reviewAnalytics";
import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import {
  applyReviewRoutingMode,
  detectReviewQrMode,
} from "./lib/reviewPortalParams";
import { resolveRootAppKind } from "./lib/platformMode";
import { markBoot } from "./lib/bootTelemetry";
import { readRestaurantPilot } from "./restaurant/pilotGate";
import { isRestaurantDemo, isRestaurantDemoDatabase, resolveRestaurantEntry } from "./restaurant/demoMode";

markBoot("index_start");

// Route BEFORE loading menu App (prevents qr_session_start / menu_events).
const isReviewQr =
  typeof window !== "undefined" &&
  (window.__NAC_REVIEW_MODE__ === true ||
    detectReviewQrMode(window.location.search, window.location.hostname));

applyReviewRoutingMode(isReviewQr);

const ReviewPortal = lazy(() => import("./review/ReviewPortal"));
const LeaderboardView = lazy(() => import("./dashboard/LeaderboardView"));
const ResetPasswordView = lazy(() => import("./dashboard/views/ResetPasswordView"));
const AdminDashboard = lazy(() => import("./dashboard/AdminDashboard"));
const InventoryApp = lazy(() => import("./inventory/InventoryApp"));
const MenuApp = lazy(() => import("./App"));
const RestaurantSim = lazy(() => import("./restaurant/RestaurantSim"));
const WaiterPos = lazy(() => import("./restaurant/waiter/WaiterPos"));

const searchParams =
  typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
const waiterPos = searchParams?.get("waiter-pos") === "1";
const serviceDb = searchParams?.get("restaurant-db") === "1";
const serviceSim = searchParams?.get("restaurant-sim") === "1";
const demoSearch = searchParams?.toString() || "";
const pageHost = typeof window !== "undefined" ? window.location.hostname : "";
const demoMode = isRestaurantDemo(demoSearch, pageHost);
const demoDatabase = isRestaurantDemoDatabase(demoSearch, pageHost);

const root = ReactDOM.createRoot(document.getElementById("root"));

const rootKind =
  typeof window !== "undefined"
    ? resolveRootAppKind({
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
        isReviewQr,
      })
    : "public-menu";

function renderRestaurant() {
  const databaseMode = serviceDb || demoDatabase;
  if (typeof document !== "undefined" && demoMode) {
    document.title = "NAC OS Demo";
  }
  if (waiterPos) {
    root.render(
      <React.StrictMode>
        <Suspense fallback={<div style={{ minHeight: "100vh", background: "#ebe6df" }} />}>
          <WaiterPos databaseMode={databaseMode} />
        </Suspense>
      </React.StrictMode>,
    );
    return;
  }
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#efeae2" }} />}>
        <RestaurantSim databaseMode={databaseMode} />
      </Suspense>
    </React.StrictMode>,
  );
}

function renderPlatform() {
  if (rootKind === "reset-password") {
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0908" }} />}>
        <ResetPasswordView />
      </Suspense>
    </React.StrictMode>,
  );
} else if (rootKind === "leaderboard") {
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0908" }} />}>
        <LeaderboardView />
      </Suspense>
    </React.StrictMode>,
  );
} else if (rootKind === "inventory") {
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0d1112" }} />}>
        <InventoryApp />
      </Suspense>
    </React.StrictMode>,
  );
} else if (rootKind === "review") {
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0908" }} />}>
        <ReviewPortal />
      </Suspense>
    </React.StrictMode>,
  );
} else if (rootKind === "admin") {
  root.render(
    <React.StrictMode>
      <Suspense
        fallback={
          <div
            style={{
              minHeight: "100vh",
              background: "#0a0908",
              color: "#f9f9f7",
              fontFamily:
                'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
              padding: "28px 32px",
            }}
          >
            <p style={{ opacity: 0.55, letterSpacing: "0.08em", fontSize: 12, margin: 0 }}>
              NAC HOSPITALITY OS
            </p>
            <h1 style={{ fontWeight: 500, fontSize: "1.75rem", margin: "10px 0 6px" }}>
              Overview
            </h1>
            <p style={{ opacity: 0.5, margin: 0 }}>Loading workspace…</p>
          </div>
        }
      >
        <AdminDashboard />
      </Suspense>
    </React.StrictMode>,
  );
} else if (rootKind === "branch-unavailable") {
  root.render(
    <main style={{ minHeight: "100vh", background: "#0a0908", color: "#f9f9f7", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
      <div><h1>NAC Hettin</h1><p>The guest menu is not available yet.</p></div>
    </main>,
  );
} else {
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div style={{ minHeight: "100vh", background: "#f9f9f7" }} />}>
        <MenuApp />
      </Suspense>
    </React.StrictMode>,
  );
  }
}

const restaurantEntry = resolveRestaurantEntry({
  search: demoSearch,
  hostname: pageHost,
  restaurantPilot: false,
});
if (restaurantEntry.surface === "restaurant") {
  renderRestaurant();
} else if (restaurantEntry.reason === "restaurant_closed") {
  readRestaurantPilot().then((flags) => {
    const opened = resolveRestaurantEntry({
      search: demoSearch,
      hostname: pageHost,
      restaurantPilot: flags.restaurantPilot === true,
    });
    if (opened.surface === "restaurant") renderRestaurant();
    else renderPlatform();
  });
} else {
  renderPlatform();
}

if (rootKind !== "review") {
  import("./reportWebVitals").then(({ default: reportWebVitals }) => {
    reportWebVitals();
  });
}

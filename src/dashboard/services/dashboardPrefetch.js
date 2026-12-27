/**
 * Idle prefetch for commercial, coverage, and weekly snapshots.
 * Kept out of the AdminDashboard static graph so cold boot stays light.
 */

import { cachedDashboardQuery } from "./dashboardQueryCache";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { fetchOperationalCoverage } from "./operationalCoverageService";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding } from "./weeklyReportingService";

export function prefetchManagementSnapshots({ branchId = "khobar", profile } = {}) {
  const branch = branchId && branchId !== "all" ? branchId : "khobar";
  const weekEnding = latestCompletedWeekEnding();
  cachedDashboardQuery(
    ["commercial", branch, 30],
    () => fetchLiveCommercialSnapshot({ branchId: branch, days: 30 }),
  ).catch(() => {});
  fetchOperationalCoverage({ branchId: branch }).catch(() => {});
  cachedDashboardQuery(
    ["weekly", branch, weekEnding],
    () => fetchWeeklyReportingSnapshot({
      branchId: branch,
      weekEnding,
      getProfile: () => profile,
    }),
  ).catch(() => {});
}

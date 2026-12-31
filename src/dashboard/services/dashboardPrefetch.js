/**
 * Idle prefetch for commercial, coverage, and weekly snapshots.
 * Kept out of the AdminDashboard static graph so cold boot stays light.
 */

import { cachedDashboardQuery } from "./dashboardQueryCache";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { fetchOperationalCoverage } from "./operationalCoverageService";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding } from "./weeklyReportingService";

export function prefetchManagementSnapshots({ branchId = "khobar", profile, includeWeekly = false } = {}) {
  const branch = branchId && branchId !== "all" ? branchId : "khobar";
  // fetchLiveCommercialSnapshot already caches ["commercial", branch, 30].
  fetchLiveCommercialSnapshot({ branchId: branch, days: 30 }).catch(() => {});
  fetchOperationalCoverage({ branchId: branch }).catch(() => {});
  if (!includeWeekly) return;
  const weekEnding = latestCompletedWeekEnding();
  cachedDashboardQuery(
    ["weekly", branch, weekEnding],
    () => fetchWeeklyReportingSnapshot({
      branchId: branch,
      weekEnding,
      getProfile: () => profile,
    }),
    { shouldCache: (value) => !value?.suppressed && !value?.sourceErrors?.length },
  ).catch(() => {});
}

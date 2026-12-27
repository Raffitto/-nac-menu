/**
 * Permitted multi-branch commercial comparison.
 * Unauthorized branches are never fetched. Missing branch totals stay Unavailable.
 */

import { canFetchCrossBranchComparison } from "../../lib/rbacQueryScope";
import { allowedBranchIds } from "../config/rbac";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { cachedDashboardQuery } from "./dashboardQueryCache";
import { branchComparisonRows } from "./executiveChartData";

const PUBLIC_HIDDEN_BRANCHES = new Set(["hettin"]);

export function comparisonBranchIds(profile) {
  if (!canFetchCrossBranchComparison(profile) && profile?.authenticated) {
    return [];
  }
  return allowedBranchIds(profile).filter((id) => !PUBLIC_HIDDEN_BRANCHES.has(id) || profile?.branchIds?.includes("hettin"));
}

export async function fetchBranchCommercialComparison({ profile, days = 7 } = {}) {
  const branchIds = comparisonBranchIds(profile);
  if (branchIds.length < 2) {
    return { status: "unavailable", rows: [], reason: "Multi-branch comparison requires a permitted network role." };
  }

  const snapshots = {};
  await Promise.all(
    branchIds.map(async (branchId) => {
      snapshots[branchId] = await cachedDashboardQuery(
        ["commercial", branchId, days],
        () => fetchLiveCommercialSnapshot({ branchId, days }),
      );
    }),
  );

  return {
    status: "live",
    rows: branchComparisonRows(snapshots),
    reason: null,
  };
}

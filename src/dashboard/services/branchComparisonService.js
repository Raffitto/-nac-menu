/**
 * Permitted multi-branch commercial comparison.
 * Unauthorized branches are never fetched. Missing branch totals stay Unavailable.
 */

import { canFetchCrossBranchComparison } from "../../lib/rbacQueryScope";
import { allowedBranchIds } from "../config/rbac";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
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

  // A branch-level outage must not erase a successful, permitted sibling.
  const results = await Promise.allSettled(
    branchIds.map((branchId) => fetchLiveCommercialSnapshot({ branchId, days })),
  );
  const snapshots = Object.fromEntries(branchIds.map((id, index) => [
    id,
    results[index].status === "fulfilled" ? results[index].value : null,
  ]));
  const rows = branchComparisonRows(snapshots);
  const available = rows.filter((row) => row.status === "live" && row.netSales != null).length;
  const status = available === rows.length ? "live" : (available ? "partial" : "unavailable");

  return {
    status,
    rows,
    reason: status === "live" ? null : status === "partial"
      ? "Some permitted branch sales are unavailable; verified branches are shown."
      : "No permitted branch sales could be verified. This is not zero sales.",
  };
}

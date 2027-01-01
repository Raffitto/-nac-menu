import { useGooglePlacesContext } from "../context/GooglePlacesContext";
import { useRbacOptional } from "../context/RbacContext";
import { reviewAllowedBranchIds } from "../config/rbac";
import { reputationBranchIds } from "../services/branchReputationService";
import useBranchReputation from "./useBranchReputation";

/** One shared, explicitly authorized reputation source inside an admin hub. */
export function useGooglePlaceMetrics(branchId = null) {
  const shared = useGooglePlacesContext();
  const rbac = useRbacOptional();
  const branchKey = branchId ? String(branchId).toLowerCase() : null;
  const scopeIds = reputationBranchIds(!shared && rbac?.profile?.authenticated ? reviewAllowedBranchIds(rbac.profile) : []);
  const fallback = useBranchReputation(scopeIds);
  const resolvedScope = shared?.scopeIds || scopeIds;
  const resolvedByBranch = shared?.byBranch || fallback.byBranch;
  const resolvedLoadingByBranch = shared?.loadingByBranch || fallback.loadingByBranch;
  const loading = branchKey
    ? Boolean(resolvedLoadingByBranch[branchKey])
    : resolvedScope.some((id) => resolvedLoadingByBranch[id]);
  const error = shared ? shared.error : (!loading && resolvedScope.length && resolvedScope.every((id) => resolvedByBranch[id]?.rating == null) ? "unavailable" : null);

  return {
    loading,
    byBranch: resolvedByBranch,
    loadingByBranch: resolvedLoadingByBranch,
    scopeIds: resolvedScope,
    forBranch: branchKey && resolvedScope.includes(branchKey) ? resolvedByBranch[branchKey] || null : null,
    error,
  };
}

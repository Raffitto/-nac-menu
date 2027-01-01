import { allowedBranchIds } from "../config/rbac";

const NETWORK_FILTERS = new Set(["all", "network"]);

/**
 * Resolve the Overview commercial branch without leaking unauthorized sales.
 * Network / all uses Khobar only when that branch is allowed; otherwise the
 * first permitted branch. A manager without Khobar access never receives Khobar.
 */
export function resolveOverviewCommercialBranch(requestedBranch, profile) {
  if (!profile?.authenticated || profile.assignmentPending) return null;
  const allowed = allowedBranchIds(profile);
  const requested = requestedBranch && !NETWORK_FILTERS.has(String(requestedBranch))
    ? String(requestedBranch)
    : null;

  if (requested) {
    if (allowed.includes(requested)) return requested;
    return allowed[0] || null;
  }

  if (allowed.includes("khobar")) return "khobar";
  return allowed[0] || null;
}

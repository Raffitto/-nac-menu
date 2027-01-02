import { queryDeadline } from "./queryDeadline";

export class DashboardAccountScopeError extends Error {
  constructor(message = "Management account changed; refresh after signing in.") {
    super(message);
    this.name = "DashboardAccountScopeError";
    this.code = "dashboard_account_scope";
  }
}

/** Session and effective permissions qualify every management cache and render. */
export function dashboardSessionIdentity(session) {
  if (session?.user?.id) return String(session.user.id);
  if (session?.user?.email) return String(session.user.email).trim().toLowerCase();
  return null;
}

export function dashboardAccountScope(profile, session) {
  if (!profile?.authenticated || profile.assignmentPending || session === null) return null;
  const sessionIdentity = dashboardSessionIdentity(session);
  const email = String(profile.email || "").trim().toLowerCase();
  const sessionEmail = String(session?.user?.email || "").trim().toLowerCase();
  if (sessionEmail && email && sessionEmail !== email) return null;
  const identity = sessionIdentity || (session === undefined ? String(profile.userId || profile.id || email || "") : "");
  if (!identity) return null;
  return JSON.stringify([
    identity, email, profile.role || null, [...(profile.permissions || [])].sort(),
    [...(profile.branchIds || [])].sort(), profile.branchScope || null, Boolean(profile.allBranches),
  ]);
}

export function commercialCacheKey(branchId, days, endDate, accountScope) {
  return ["commercial", branchId, days, ...(endDate ? [endDate] : []), "account", accountScope];
}

export function coverageCacheKey(branchId, asOfDate, accountScope) {
  return ["coverage", branchId, asOfDate || "", "account", accountScope];
}

export function weeklyCacheKey(branchId, weekEnding, accountScope) {
  return ["weekly", branchId, weekEnding, "account", accountScope];
}

export async function readDashboardSession(client) {
  if (typeof client?.auth?.getSession !== "function") return null;
  try {
    const result = await queryDeadline(() => client.auth.getSession(), 3500);
    if (result?.error) throw new DashboardAccountScopeError("Management session could not be verified.");
    return result?.data?.session || null;
  } catch {
    throw new DashboardAccountScopeError("Management session could not be verified.");
  }
}

export async function assertDashboardSession(client, expectedIdentity) {
  const identity = dashboardSessionIdentity(await readDashboardSession(client));
  if (!expectedIdentity || identity !== expectedIdentity) {
    throw new DashboardAccountScopeError();
  }
  return identity;
}

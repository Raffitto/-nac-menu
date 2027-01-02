// Private in-memory lifecycle key. Never stored or used as an authorization grant.
export function inventoryWorkspaceScopeKey({ branchId, access, rbacProfile, scopeIdentity, periodStart, periodEnd } = {}) {
  return JSON.stringify([
    scopeIdentity || null,
    branchId || null,
    access?.email || null,
    access?.vaultRole || null,
    access?.primaryBranchId || null,
    [...(access?.branchIds || [])].sort(),
    rbacProfile?.userId || rbacProfile?.email || null,
    Boolean(rbacProfile?.authenticated),
    rbacProfile?.role || null,
    Boolean(rbacProfile?.allBranches),
    rbacProfile?.branchScope || null,
    [...(rbacProfile?.branchIds || rbacProfile?.allowedBranchIds || [])].sort(),
    [...(rbacProfile?.permissions || [])].sort(),
    periodStart || null,
    periodEnd || null,
  ]);
}

export function validInventoryPeriod(start, end) {
  const isDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
  };
  return isDate(start) && isDate(end) && start <= end;
}

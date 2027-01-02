/**
 * Menu CMS branch scoping — query filters + RBAC enforcement for MenuManager.
 */

import { normalizeBranchId } from "../dashboard/utils/branchIdentity";
import { allowedBranchIds, PERMISSIONS } from "../dashboard/config/rbac";

export function resolveMenuEditorBranch(rbacProfile, requestedBranch) {
  if (!rbacProfile?.authenticated) {
    return normalizeBranchId(requestedBranch) || "khobar";
  }
  const allowed = menuEditorBranchIds(rbacProfile);
  const requested = normalizeBranchId(requestedBranch);
  if (requested && allowed.includes(requested)) return requested;
  return (rbacProfile.allBranches && allowed.includes("khobar") ? "khobar" : allowed[0]) || null;
}

export function menuEditorBranchIds(rbacProfile) {
  if (rbacProfile?.authenticated !== true) return [];
  return [...new Set(allowedBranchIds(rbacProfile).map(normalizeBranchId).filter(Boolean))];
}

export function canEditMenuEngineering(rbacProfile) {
  if (!rbacProfile?.authenticated) return false;
  return menuEditorBranchIds(rbacProfile).length > 0 && (rbacProfile.permissions || []).includes(PERMISSIONS.MANAGE_MENU);
}

export function canViewMenuEngineering(rbacProfile) {
  if (!rbacProfile?.authenticated) return false;
  return (
    (rbacProfile.permissions || []).includes(PERMISSIONS.VIEW_MENU) ||
    (rbacProfile.permissions || []).includes(PERMISSIONS.MANAGE_MENU)
  );
}

export function assertMenuBranchAccess(rbacProfile, branchId) {
  const target = normalizeBranchId(branchId);
  if (!target) throw new Error("Invalid branch for menu operation.");
  if (!rbacProfile?.authenticated || !menuEditorBranchIds(rbacProfile).includes(target)) {
    throw new Error("You can only edit menu data for your assigned branch.");
  }
  return target;
}

export function menuBranchQueryFilter(query, branchId, column = "branch_id") {
  const id = normalizeBranchId(branchId);
  if (!id) return query;
  return query.eq(column, id);
}

/** Prevent branch managers from retargeting rows to another branch via API payload. */
export function lockBranchIdOnPayload(payload = {}, branchId, rbacProfile) {
  if (!payload || typeof payload !== "object") return payload;
  const locked = normalizeBranchId(branchId);
  if (!locked) return payload;
  if (rbacProfile?.allBranches) return payload;
  return { ...payload, branch_id: locked };
}

/** Global add-on catalog CRUD (network admin / developer only at DB layer). */
export function canManageGlobalAddOns(rbacProfile) {
  return Boolean(rbacProfile?.allBranches);
}

import { CANONICAL_BRANCH_IDS, normalizeBranchId } from "../dashboard/utils/branchIdentity";
import { branchDashboardName } from "../dashboard/config/branchDisplayConfig";

export const INVENTORY_BRANCHES = Object.freeze(CANONICAL_BRANCH_IDS.map(id => ({ id, label: branchDashboardName(id) })));

export function authorizedInventoryBranches(access) {
  if (["ceo", "super_admin", "ops_manager"].includes(access?.vaultRole)) return INVENTORY_BRANCHES;
  const allowed = new Set([access?.primaryBranchId, ...(access?.branchIds || [])].map(normalizeBranchId).filter(Boolean));
  return INVENTORY_BRANCHES.filter(branch => allowed.has(branch.id));
}


export const INVENTORY_TABS = Object.freeze([
  { id: "invoices", label: "Invoice Review" },
  { id: "receiving", label: "Receiving" },
  { id: "ingredients", label: "Ingredients" },
  { id: "food-bible", label: "Food Bible" },
  { id: "truth", label: "Truth" },
  { id: "recipe-review", label: "Recipe review" },
  { id: "ingredient-verification", label: "Ingredient verification" },
  { id: "recipe-versions", label: "Recipe versions" },
]);

export function inventoryBranchFromLocation(defaultBranch = "khobar") {
  if (typeof window === "undefined") return defaultBranch;
  const requested = normalizeBranchId(new URLSearchParams(window.location.search).get("branch"));
  return INVENTORY_BRANCHES.some(({ id }) => id === requested) ? requested : defaultBranch;
}

export function inventoryTabFromLocation(defaultTab = "invoices") {
  if (typeof window === "undefined") return defaultTab;
  const requested = new URLSearchParams(window.location.search).get("view");
  return INVENTORY_TABS.some(({ id }) => id === requested) ? requested : defaultTab;
}

export function syncInventoryLocation({ branchId, activeTab }) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  params.set("branch", branchId);
  params.set("view", activeTab);
  const next = `/inventory?${params.toString()}`;
  if (`${window.location.pathname}${window.location.search}` !== next) {
    window.history.replaceState({}, "", next);
  }
}

import { supabase } from "./supabase";
import { requireMenuEditorAuth, invalidateMenuCache } from "./menuApi";
import { normalizeBranchId } from "../dashboard/utils/branchIdentity";
import { isStagingCatalogueMode } from "./stagingCatalogueGuard";

export const LINKED_AVAILABILITY_UNAVAILABLE = "Linked availability service is unavailable. No direct catalogue fallback was used; reload before trying again.";
const ACTIONS = new Set(["hide_group", "hide_group_until", "restore_group", "show_placement"]);

// Exact branch + stable placement identity only, never a name/slug heuristic.
export function linkedAvailabilityTargets(sections, ids, branchId) {
  const branch = normalizeBranchId(branchId);
  const selected = new Set(ids || []);
  const rows = (sections || []).flatMap(section => section.items || []).filter(item => selected.has(item.id));
  if (!branch || rows.length !== selected.size || rows.some(item => item.branch_id !== branch)) {
    throw new Error("The selection belongs to another or outdated branch. Reload the current menu.");
  }
  const identities = new Set();
  return rows.filter(item => {
    const key = item.placement_group_id ? `group:${item.placement_group_id}` : `item:${item.id}`;
    if (identities.has(key)) return false;
    identities.add(key);
    return true;
  });
}

export function linkedAvailabilityExpectedState(item) {
  for (const field of ["placement_group_id", "active", "hidden_until", "sold_out"]) {
    if (!Object.prototype.hasOwnProperty.call(item || {}, field)) throw new Error("Availability state is incomplete; reload the menu.");
  }
  return { placement_group_id: item.placement_group_id ?? null, active: item.active ?? null,
    hidden_until: item.hidden_until ?? null, sold_out: item.sold_out ?? null };
}

export async function applyLinkedMenuAvailability({ branchId, item, visibilityAction = null, hiddenUntil = null, soldOut = null, isCurrentScope = () => true }) {
  const branch = normalizeBranchId(branchId);
  if (!branch || !item?.id || item.branch_id !== branch) throw new Error("The selected placement is not in the current branch. Reload first.");
  if (isStagingCatalogueMode()) throw new Error("Linked live availability cannot be used in staging.");
  if ((visibilityAction != null && !ACTIONS.has(visibilityAction)) || (visibilityAction == null && typeof soldOut !== "boolean")) throw new Error("Select an explicit availability change.");
  const expected = linkedAvailabilityExpectedState(item);
  await requireMenuEditorAuth();
  if (!isCurrentScope()) throw new Error("Menu branch or account changed. No availability request was sent.");
  const { data, error } = await supabase.rpc("apply_menu_linked_availability", {
    p_branch: branch, p_item_id: item.id, p_expected_state: expected,
    p_visibility_action: visibilityAction, p_hidden_until: hiddenUntil, p_sold_out: soldOut,
  });
  if (error?.code === "PGRST202" || error?.code === "42883") throw new Error(LINKED_AVAILABILITY_UNAVAILABLE);
  if (error) throw new Error(error.message || "Availability result is unverified. Reload before retrying.");
  if (!data?.ok || data.branch_id !== branch || data.item_id !== item.id || data.visibility_action !== visibilityAction ||
    !Number.isInteger(data.member_count) || data.member_count < 1 ||
    [data.visibility_changed_count,data.sold_out_changed_count,data.held_count].some(n=>!Number.isInteger(n) || n<0 || n>data.member_count)) {
    throw new Error("Linked availability receipt is unverified. Reload before trying again.");
  }
  invalidateMenuCache();
  return data;
}

export function linkedAvailabilityMessage(receipt, { visibilityAction = null, soldOut = null } = {}) {
  const count = receipt.member_count;
  const labels = [];
  if (visibilityAction === "hide_group" || visibilityAction === "hide_group_until") labels.push(`Visibility updated for ${receipt.visibility_changed_count} of ${count} exact linked placement${count === 1 ? "" : "s"}; independently hidden rows remain protected.`);
  if (visibilityAction === "restore_group") labels.push(receipt.visibility_changed_count
    ? `Restored ${receipt.visibility_changed_count} previously linked-hidden placement${receipt.visibility_changed_count === 1 ? "" : "s"}; independently hidden rows stay hidden.`
    : "No recorded linked hide to restore. Use Show this placement only for an intentional activation.");
  if (visibilityAction === "show_placement") labels.push("Only the selected placement's visibility was updated.");
  if (soldOut != null) labels.push(`${soldOut ? "Marked sold out" : "Cleared sold out"} on ${count} exact linked placement${count === 1 ? "" : "s"}; visibility was not changed by the 86 action.`);
  return labels.join(" ");
}

import { supabase } from "./supabase";
import { normalizeBranchId } from "../dashboard/utils/branchIdentity";
import {
  isStagingCatalogueMode,
  stagingCatalogueWriteError,
  stagingGuestVisibleWriteRefusal,
} from "./stagingCatalogueGuard";

const DRAFT_FIELDS = ["name_en", "name_ar", "desc_en", "desc_ar", "price", "calories", "image", "sold_out", "active", "hidden_until"];

export function overlayMenuDraft(item, draft) {
  if (!item || !draft?.payload) return item;
  const next = { ...item, draftPending: true };
  for (const field of DRAFT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(draft.payload, field)) next[field] = draft.payload[field];
  }
  if (Array.isArray(draft.allergen_ids)) next.draftAllergenIds = draft.allergen_ids;
  return next;
}

export async function listMenuItemDrafts(branchId) {
  if (!isStagingCatalogueMode()) return { data: [], error: null };
  const branch = normalizeBranchId(branchId);
  if (!branch || !supabase) return { data: [], error: null };
  const { data, error } = await supabase
    .from("menu_item_drafts")
    .select("item_id, branch_id, payload, allergen_ids, updated_at")
    .eq("branch_id", branch);
  return { data: data || [], error };
}

export async function saveMenuItemDraft({ itemId, branchId, payload, allergenIds }) {
  if (!isStagingCatalogueMode()) {
    return { error: new Error("Menu item drafts are only enabled in staging catalogue mode.") };
  }
  const branch = normalizeBranchId(branchId);
  if (!itemId || !branch) return { error: new Error("Draft needs an item and a branch.") };
  const targetError = stagingCatalogueWriteError();
  if (targetError) return { error: targetError };
  const { data: item, error: itemError } = await supabase
    .from("menu_items")
    .select("id, active, hidden_until")
    .eq("id", itemId)
    .maybeSingle();
  if (itemError) return { error: itemError };
  const refusal = stagingGuestVisibleWriteRefusal(item);
  if (refusal) return { error: new Error(refusal) };
  const previous = await readMenuItemDraft(itemId);
  const clean = { ...(previous.data?.payload || {}) };
  for (const field of DRAFT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload || {}, field)) clean[field] = payload[field];
  }
  if (payload?.placements) clean.placements = payload.placements;
  const nextAllergens = Array.isArray(allergenIds) ? allergenIds : (previous.data?.allergen_ids || []);
  const { error } = await supabase.from("menu_item_drafts").upsert({
    item_id: itemId,
    branch_id: branch,
    payload: clean,
    allergen_ids: nextAllergens,
    updated_at: new Date().toISOString(),
  });
  return { error };
}

export async function readMenuItemDraft(itemId) {
  if (!isStagingCatalogueMode()) return { data: null, error: null };
  if (!itemId || !supabase) return { data: null, error: null };
  const { data, error } = await supabase
    .from("menu_item_drafts")
    .select("item_id, branch_id, payload, allergen_ids")
    .eq("item_id", itemId)
    .maybeSingle();
  return { data, error };
}

export async function deleteMenuItemDraft(itemId) {
  if (!isStagingCatalogueMode()) return { error: null };
  if (!itemId || !supabase) return { error: null };
  const { error } = await supabase
    .from("menu_item_drafts")
    .delete()
    .eq("item_id", itemId);
  return { error };
}

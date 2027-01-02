import { supabase } from "./supabase";
import { sortDessertItems } from "./menuPresentation";

/**
 * Private reorder RPCs. Never fall back to canonical menu_items writes when
 * capability is absent, access is denied, or the expected version is stale.
 * Draft IDs are optimistic concurrency tokens and a full section permutation
 * is the smallest safe reorder unit (including inactive/hidden placements).
 */
export const REORDER_UNAVAILABLE = "Private order drafts are unavailable. No item order was changed.";

export function sameOrder(left, right) {
  return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((id, index) => id === right[index]);
}

function ids(items = []) {
  return items.map(item => item?.id);
}

function validIds(values) {
  return Array.isArray(values) && values.every(id => typeof id === "string" && id.length > 0)
    && new Set(values).size === values.length;
}

function sameMembership(left, right) {
  return validIds(left) && validIds(right) && left.length === right.length && left.every(id => right.includes(id));
}

function numericOrder(item) {
  if (item?.sort_order == null || item.sort_order === "") return Infinity;
  const value = Number(item.sort_order);
  return Number.isFinite(value) ? value : Infinity;
}

export function canonicalOrder(items = []) {
  return [...items].sort((a, b) => {
    const av = numericOrder(a);
    const bv = numericOrder(b);
    if (av !== bv) return av < bv ? -1 : 1;
    // UUIDs sorted by database UUID ordering; canonical lowercase text has
    // identical lexicographic ordering.
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  }).map(item => item.id);
}

export const knownGuestOrderMode = mode => mode === "legacy" || mode === "canonical";

/** Legacy guest ranking matches the deployed presentation rule; CAS still uses
 * raw sort_order/UUID order. Inactive placements are included in the admin view. */
export function guestDisplayOrder(section) {
  const items=section?.items || [];
  const raw=canonicalOrder(items);
  if (section?.guest_order_mode === "canonical") return raw;
  const byId=new Map(items.map(item=>[item.id,item]));
  return sortDessertItems(raw.map(id=>({id,en:byId.get(id)?.name_en}))).map(row=>row.id);
}

export function orderDraftMatchesSection(draft,section) {
  return Boolean(section && knownGuestOrderMode(section.guest_order_mode) && section.guest_order_mode===draft.base_guest_order_mode
    && sameOrder(canonicalOrder(section.items||[]),draft.base_order) && sameOrder(guestDisplayOrder(section),draft.base_display_order));
}

export function singleSectionPermutation(beforeSections, afterSections) {
  const beforeIds = ids(beforeSections);
  const afterIds = ids(afterSections);
  if (!sameOrder(beforeIds, afterIds)) throw new Error("Moving or reordering whole sections is not supported by private order drafts.");
  const changed = [];
  beforeSections.forEach((before, index) => {
    const previous = ids(before.items || []);
    const desired = ids(afterSections[index]?.items || []);
    if (!sameMembership(previous, desired)) throw new Error("Moving items across sections is not supported by private order drafts.");
    if (!sameOrder(previous, desired)) changed.push({ sectionId: before.id, previous, desired });
  });
  if (changed.length > 1) throw new Error("Reorder one section at a time so every affected placement can be reviewed.");
  return changed[0] || null;
}

function normalizeDraft(row, branch) {
  if (!row || typeof row.id !== "string" || typeof row.section_id !== "string"
    || row.branch_id !== branch || !knownGuestOrderMode(row.base_guest_order_mode) || !sameMembership(row.base_order, row.desired_order) || !sameMembership(row.base_order,row.base_display_order)) {
    throw new Error("Invalid private reorder draft response. No further changes were attempted.");
  }
  return { ...row, base_order: [...row.base_order], base_display_order:[...row.base_display_order], desired_order: [...row.desired_order] };
}

export function previewPrivateReorderDrafts(sections, drafts = []) {
  const bySection = new Map(drafts.map(row => [row.section_id, row]));
  return sections.map(section => {
    const draft = bySection.get(section.id);
    const items = section.items || [];
    const byId = new Map(items.map(item => [item.id, item]));
    const display = draft && orderDraftMatchesSection(draft,section) && sameMembership(draft.base_order,draft.desired_order)
      ? draft.desired_order : guestDisplayOrder(section);
    if (sameOrder(items.map(item=>item.id),display)) return section;
    return { ...section, items: display.map(id=>byId.get(id)) };
  });
}

export function describeOrderDraft(draft, snapshot) {
  const section = (snapshot?.sections || []).find(row => row.id === draft.section_id);
  const items = (snapshot?.menu_items || []).filter(row => row.section_id === draft.section_id);
  const byId = new Map(items.map(row => [row.id, row.name_en]));
  const comparable = orderDraftMatchesSection(draft,section?{...section,items}:null);
  return {
    sectionName: section?.name_en || "Section details unavailable",
    comparable,
    movements: draft.desired_order.flatMap((id, index) => {
      const from = draft.base_display_order.indexOf(id);
      if (from === index) return [];
      return [{ id, name: byId.get(id) || "Placement " + id, from: from + 1, to: index + 1 }];
    }),
  };
}

async function rpc(name, args, client = supabase) {
  if (!client?.rpc) throw new Error(REORDER_UNAVAILABLE);
  const { data, error } = await client.rpc(name, args);
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new Error(REORDER_UNAVAILABLE);
    if (error.code === "40001") throw new Error("Order changed since review. Reload the private drafts; no stale change was applied.");
    throw new Error(error.message || "Private order operation failed. Reload before retrying.");
  }
  return data;
}

export async function listMenuReorderDrafts(branch, client = supabase) {
  const data = await rpc("list_menu_reorder_drafts", { p_branch: branch }, client);
  if (!Array.isArray(data)) throw new Error(REORDER_UNAVAILABLE);
  return data.map(row => normalizeDraft(row, branch));
}

export async function stageMenuReorder({ branch, sectionId, desiredOrder, baseOrder, expectedDraftId = null, expectedGuestOrderMode, baseDisplayOrder }, client = supabase) {
  if (!knownGuestOrderMode(expectedGuestOrderMode) || !validIds(desiredOrder) || !sameMembership(desiredOrder, baseOrder) || !sameMembership(baseOrder,baseDisplayOrder) || sameOrder(desiredOrder, baseDisplayOrder))
    throw new Error("A private reorder requires a changed complete section order.");
  const data = normalizeDraft(await rpc("stage_menu_reorder", {
    p_branch: branch, p_section_id: sectionId, p_item_ids: desiredOrder,
    p_expected_order: baseOrder, p_expected_draft_id: expectedDraftId, p_expected_guest_order_mode: expectedGuestOrderMode,
  }, client), branch);
  if (data.section_id !== sectionId || data.base_guest_order_mode!==expectedGuestOrderMode || !sameOrder(data.base_order, baseOrder) || !sameOrder(data.base_display_order,baseDisplayOrder) || !sameOrder(data.desired_order, desiredOrder))
    throw new Error("Private draft response differs from requested order. Reload before retrying.");
  return data;
}

export async function publishMenuReorderDrafts(branch, selectedDraftIds, key, client = supabase) {
  if (!validIds(selectedDraftIds) || !selectedDraftIds.length || !key) throw new Error("Select private order drafts to publish.");
  const data = await rpc("publish_menu_reorder_drafts", { p_branch: branch, p_draft_ids: selectedDraftIds, p_idempotency_key: key }, client);
  if (data?.ok !== true || data.branch_id !== branch || !sameMembership(data.draft_ids, selectedDraftIds) || !data.receipt_id)
    throw new Error("Selected reorder receipt could not be verified. Reload before retrying.");
  return data;
}

export async function discardMenuReorderDrafts(branch, selectedDraftIds, client = supabase) {
  if (!validIds(selectedDraftIds) || !selectedDraftIds.length) throw new Error("Select private order drafts to discard.");
  const data = await rpc("discard_menu_reorder_drafts", { p_branch: branch, p_draft_ids: selectedDraftIds }, client);
  if (data?.ok !== true || data.branch_id !== branch || !sameMembership(data.draft_ids, selectedDraftIds))
    throw new Error("Private draft discard receipt could not be verified. Reload before retrying.");
  return data;
}

export function verifySelectedReorderSnapshot(snapshot, drafts) {
  if (!snapshot || !Array.isArray(snapshot.menu_items)) return false;
  return drafts.every(draft => (snapshot.sections||[]).some(section=>section.id===draft.section_id&&section.guest_order_mode==="canonical") && sameOrder(canonicalOrder(snapshot.menu_items.filter(item => item.section_id === draft.section_id)), draft.desired_order));
}

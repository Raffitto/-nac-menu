import { supabase } from "./supabase";

export const ITEM_EDIT_FIELDS = Object.freeze(["name_en", "name_ar", "desc_en", "desc_ar", "price", "calories", "vegetarian", "vegan", "featured", "new_item"]);
const boolFields = new Set(["vegetarian", "vegan", "featured", "new_item"]);
const requiredText = new Set(["name_en", "name_ar", "price"]);
export const ITEM_EDIT_UNAVAILABLE = "Private item editing is unavailable. No menu content was changed.";
const fields = new Set(ITEM_EDIT_FIELDS);
const sameIds = (a,b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && new Set(a).size === a.length && new Set(b).size === b.length && a.every(id=>b.includes(id));
const object = value => value && typeof value === "object" && !Array.isArray(value);
const valid = (field, value) => fields.has(field) && (value === null ? !requiredText.has(field) : boolFields.has(field) ? typeof value === "boolean" : typeof value === "string");
const validPatch = changes => object(changes) && Object.keys(changes).length > 0 && Object.entries(changes).every(([field,value])=>valid(field,value));
const equals = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const sameValues = (a,b) => object(a) && object(b) && Object.keys(a).length===Object.keys(b).length && Object.entries(a).every(([k,v])=>Object.prototype.hasOwnProperty.call(b,k)&&equals(v,b[k]));
const normalizedForm = (field,value) => boolFields.has(field) ? Boolean(value) : ["name_en","name_ar"].includes(field) ? String(value ?? "").trim() : String(value ?? "");

export function draftForItem(drafts, itemId) { return drafts.find(draft => draft.placement_ids.includes(itemId)) || null; }

export function normalizeItemEditDraft(row,branch) {
  if (!row || typeof row.id!=="string" || typeof row.item_id!=="string" || row.branch_id!==branch || !validPatch(row.changes)
      || !Array.isArray(row.placement_ids) || !row.placement_ids.includes(row.item_id) || !object(row.base_values)
      || !sameIds(row.placement_ids,Object.keys(row.base_values)) || !Object.values(row.base_values).every(base=>validPatch(base)&&sameIds(Object.keys(base),Object.keys(row.changes))))
    throw new Error("Invalid private item edit draft response. Reload before continuing.");
  return row;
}

/** Capture canonical fields, not an editor overlay, at the moment the editor opens. */
export async function readItemEditBase(branch,itemId,client=supabase) {
  const select=["id","branch_id","placement_group_id",...ITEM_EDIT_FIELDS].join(",");
  const first=await client.from("menu_items").select(select).eq("branch_id",branch).eq("id",itemId).maybeSingle();
  if (first.error || first.data?.branch_id!==branch || first.data?.id!==itemId) throw new Error("Current item content could not be verified.");
  let rows=[first.data];
  if (first.data.placement_group_id) {
    const group=await client.from("menu_items").select(select).eq("branch_id",branch).eq("placement_group_id",first.data.placement_group_id);
    if (group.error || !Array.isArray(group.data) || !group.data.some(row=>row.id===itemId)) throw new Error("Linked item content could not be verified.");
    rows=group.data;
  }
  if (new Set(rows.map(row=>row.id)).size!==rows.length || rows.some(row=>row.branch_id!==branch || !ITEM_EDIT_FIELDS.every(field=>valid(field,row[field])))) throw new Error("Linked item content returned incomplete fields.");
  return rows;
}

export function prepareItemEdit({ rows, itemId, current, opened, existing }) {
  const canonical=rows.find(row=>row.id===itemId);
  if (!canonical) throw new Error("Current item content could not be verified.");
  if (existing && (!sameIds(existing.placement_ids,rows.map(row=>row.id)) || !rows.every(row=>Object.entries(existing.base_values[row.id]||{}).every(([field,value])=>equals(row[field],value)))))
    throw new Error("This private edit is stale. Discard it or reload before replacing it.");
  const changes={...(existing?.changes||{})};
  for (const field of ITEM_EDIT_FIELDS) {
    const next=normalizedForm(field,current[field]);
    if (next===normalizedForm(field,opened[field])) continue;
    if (next===normalizedForm(field,canonical[field])) delete changes[field];
    else changes[field]=next;
  }
  const expected=Object.fromEntries(rows.map(row=>[row.id,Object.fromEntries(Object.keys(changes).map(field=>[field,row[field]]))]));
  return { changes, expected, unchanged: sameValues(changes,existing?.changes||{}) };
}

export function unsupportedItemEditorChanges(baseline,current) {
  if (!baseline) return true;
  const strip = raw => {
    const v=JSON.parse(raw);
    v.editingItem=Object.fromEntries(Object.entries(v.editingItem||{}).filter(([field])=>!fields.has(field)));
    return JSON.stringify(v);
  };
  return strip(baseline)!==strip(current);
}

async function rpc(name,args,client=supabase) {
  if (!client?.rpc) throw new Error(ITEM_EDIT_UNAVAILABLE);
  const { data,error }=await client.rpc(name,args);
  if (error) throw new Error(["PGRST202","42883"].includes(error.code)?ITEM_EDIT_UNAVAILABLE:error.code==="40001"?"Item content changed since review. Reload and review before retrying.":error.message||"Private item edit operation failed.");
  return data;
}
export async function listMenuItemEditDrafts(branch,client=supabase) {
  const data=await rpc("list_menu_item_edit_drafts",{p_branch:branch},client);
  if (!Array.isArray(data)) throw new Error(ITEM_EDIT_UNAVAILABLE);
  return data.map(row=>normalizeItemEditDraft(row,branch));
}
export async function stageMenuItemEdit({branch,itemId,changes,expected,expectedDraftId=null},client=supabase) {
  if (!validPatch(changes)||!object(expected)||!Object.keys(expected).includes(itemId)) throw new Error("A verified item edit requires changed allowlisted fields and exact linked base values.");
  const row=normalizeItemEditDraft(await rpc("stage_menu_item_edit",{p_branch:branch,p_item_id:itemId,p_changes:changes,p_expected_values:expected,p_expected_draft_id:expectedDraftId},client),branch);
  if (!row.placement_ids.includes(itemId)||!sameValues(row.changes,changes)||!sameIds(row.placement_ids,Object.keys(expected)) || !Object.entries(expected).every(([id,base])=>sameValues(base,row.base_values[id]))) throw new Error("Private item edit receipt differs from the staged request. Reload.");
  return row;
}
export async function applyMenuItemEdit(action,branch,draftIds,key,client=supabase) {
  if (!["publish","discard"].includes(action)||!draftIds.length||new Set(draftIds).size!==draftIds.length) throw new Error("Choose exact private item edits first.");
  const args={p_branch:branch,p_draft_ids:draftIds};
  if (action==="publish") args.p_idempotency_key=key;
  const data=await rpc(`${action}_menu_item_edit_drafts`,args,client);
  if (data?.ok!==true||data.branch_id!==branch||!sameIds(data.draft_ids,draftIds)||(action==="publish"&&!data.receipt_id)) throw new Error("Private item edit receipt could not be verified. Reload.");
  return data;
}
export function verifyItemEditRows(rows,draft) {
  return sameIds(rows.map(row=>row.id),draft.placement_ids) && rows.every(row=>Object.entries(draft.changes).every(([field,value])=>equals(row[field],value)));
}

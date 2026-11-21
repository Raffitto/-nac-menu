import { readFileSync, statSync } from "node:fs";

/**
 * The published guest catalogue is the existing baseline file.
 * Orders snapshot a price. They do not become a second menu.
 */

let cache = { path: "", mtimeMs: -1, catalogue: null };

export function resetPublishedCatalogueCache() {
  cache = { path: "", mtimeMs: -1, catalogue: null };
}

export function loadPublishedCatalogue(filePath, { read = readFileSync, stat = statSync } = {}) {
  const stamp = Number(stat(filePath).mtimeMs);
  if (cache.catalogue && cache.path === filePath && cache.mtimeMs === stamp) return cache.catalogue;
  const catalogue = JSON.parse(read(filePath, "utf8"));
  cache = { path: filePath, mtimeMs: stamp, catalogue };
  return catalogue;
}

export function moneyToMinor(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100);
  const match = String(value ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!match || String(value ?? "").trim() === "") return null;
  return Math.round(Number(match[1]) * 100);
}

export function publicationState(item) {
  const explicit = String(item?.publication || item?.status || "").trim().toLowerCase();
  if (explicit === "draft" || explicit === "review") return explicit;
  if (explicit === "published" || item?.published === true) return "published";
  return "published";
}

export function publishedItem(catalogue, itemId, branchId = catalogue?.branchId) {
  const item = (catalogue?.items || []).find((row) => String(row.id) === String(itemId)) || null;
  if (!item || item.active === false || item.sold_out === true) return { ok: false, reason: "item_not_in_menu" };
  if (publicationState(item) !== "published") return { ok: false, reason: "not_published" };
  const itemBranch = item.branch_id || catalogue?.branchId || null;
  if (branchId && itemBranch && itemBranch !== branchId) return { ok: false, reason: "branch_forbidden" };
  return { ok: true, item, copied: false };
}

export function quotePublishedLine(catalogue, { itemId, branchId, quantity, modifierIds = [], zeroPriceModifierIds = [], daypart, portion } = {}) {
  const found = publishedItem(catalogue, itemId, branchId || catalogue?.branchId);
  if (!found.ok) return found;
  if (daypart && found.item.daypart && found.item.daypart !== daypart) return { ok: false, reason: "daypart_unavailable" };
  if (portion && found.item.portion && found.item.portion !== portion) return { ok: false, reason: "portion_unavailable" };
  const unitMinor = moneyToMinor(found.item.price);
  if (unitMinor == null || !Number.isInteger(quantity) || quantity < 1) return { ok: false, reason: "price_unconfigured" };
  const addons = new Map((catalogue.addOns || []).map((row) => [String(row.id), row]));
  const allowed = new Set((catalogue.itemAddons || []).filter((link) => String(link.item_id) === String(itemId)).map((link) => String(link.addon_id)));
  let extra = 0;
  for (const id of modifierIds) {
    if (zeroPriceModifierIds.includes(String(id))) continue;
    if (!allowed.has(String(id))) return { ok: false, reason: "modifier_not_available" };
    const amount = moneyToMinor(addons.get(String(id))?.price);
    if (amount == null) return { ok: false, reason: "modifier_not_available" };
    extra += amount;
  }
  return {
    ok: true,
    copied: false,
    catalogueItemId: String(found.item.id),
    branchId: found.item.branch_id || catalogue.branchId || null,
    name: found.item.name_en || found.item.name || null,
    publication: "published",
    calories: Number.isFinite(Number(found.item.calories)) ? Number(found.item.calories) : null,
    allergens: Array.isArray(found.item.allergens) ? found.item.allergens : null,
    daypart: found.item.daypart || null,
    portion: found.item.portion || null,
    unitMinor,
    lineMinor: (unitMinor + extra) * quantity,
    source: "published_catalogue",
  };
}

/** Canonical "2 Eggs Any Style" preparation. Price does not change. Matches src/lib/eggPreparation.js. */

export const EGG_PREPARATIONS = Object.freeze([
  { id: "fried", name: "Fried" },
  { id: "scrambled", name: "Scrambled" },
  { id: "poached", name: "Poached" },
]);

function amount(value) {
  const match = String(value ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

export function requiresEggPreparation(item) {
  if (!item) return false;
  const name = String(item.name_en || item.name || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (name !== "2 eggs any style") return false;
  if (amount(item.price) !== 31) return false;
  const calories = amount(item.calories);
  return calories != null && Math.abs(calories - 461.4) < 0.05;
}

const DONENESS = Object.freeze({
  burger: ["Medium Well", "Well Done"],
  steak: ["Rare", "Medium Rare", "Medium", "Medium Well", "Well Done"],
  egg: ["Runny", "Medium", "Medium Well", "Well Done"],
});

const MILK = Object.freeze(["Regular", "Oat", "Coconut", "Almond"]);

function preparationFamily(name) {
  const label = String(name || "").trim().toLowerCase();
  if (label.includes("burger")) return "burger";
  if (label.includes("steak")) return "steak";
  if (/\beggs?\b/.test(label)) return "egg";
  if (/latte|cappuccino|americano|espresso|mocha|coffee/.test(label)) return "coffee";
  return null;
}

export function splitDraftInstructions(item, modifierIds) {
  const priced = [];
  const notes = [];
  const family = preparationFamily(item?.name_en || item?.name);
  const choices = DONENESS[family] || [];
  for (const id of (modifierIds || []).map(String)) {
    const doneness = id.match(/^local-draft:doneness:(\d+)$/);
    if (doneness) {
      const label = choices[Number(doneness[1])];
      if (!label) return { ok: false, reason: "modifier_not_available" };
      notes.push(`Doneness: ${label}`);
      continue;
    }
    const milk = id.match(/^local-draft:milk:(\d+)$/);
    if (milk) {
      const label = MILK[Number(milk[1])];
      if (!label || family !== "coffee") return { ok: false, reason: "modifier_not_available" };
      notes.push(`Milk: ${label}`);
      continue;
    }
    const decaf = id.match(/^local-draft:decaf:(\d+)$/);
    if (decaf) {
      if (family !== "coffee" || Number(decaf[1]) !== 0) return { ok: false, reason: "modifier_not_available" };
      notes.push("Decaf");
      continue;
    }
    if (id.startsWith("local-draft:")) return { ok: false, reason: "modifier_not_available" };
    priced.push(id);
  }
  return { ok: true, modifierIds: priced, instruction: notes.join(". ") };
}

export function validateOrderLine({ item, preparationId, modifierIds, allowedAddonIds, addonById, branchId }) {
  if (!item || item.active === false || item.sold_out === true) return { ok: false, reason: "item_unavailable" };
  if (item.branch_id && branchId && item.branch_id !== branchId) return { ok: false, reason: "item_not_in_menu" };
  const ids = (modifierIds || []).map(String);
  if (new Set(ids).size !== ids.length) return { ok: false, reason: "modifier_duplicate" };
  let preparation = null;
  if (requiresEggPreparation(item)) {
    preparation = EGG_PREPARATIONS.find((row) => row.id === preparationId) || null;
    if (!preparation) return { ok: false, reason: "preparation_required" };
  } else if (preparationId) {
    return { ok: false, reason: "preparation_not_available" };
  }
  for (const id of ids) {
    if (!allowedAddonIds.has(id)) return { ok: false, reason: "modifier_not_available" };
    const addon = addonById.get(id);
    if (!addon || addon.active === false) return { ok: false, reason: "modifier_not_available" };
  }
  return { ok: true, preparation, modifierIds: ids };
}

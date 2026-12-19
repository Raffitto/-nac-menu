/**
 * Owner-approved preparation choices.
 * Doneness is an instruction and does not change the price.
 * Milk and decaf prices are not in the catalogue as separate records.
 * Those choices stay local drafts and must not be charged.
 */

const COMBINED_MILK = /milk upgrade \(almond, oat, coconut\)/i;

const BURGER_DONENESS = ["Medium Well", "Well Done"];
const EGG_DONENESS = ["Runny", "Medium", "Medium Well", "Well Done"];
const STEAK_DONENESS = ["Rare", "Medium Rare", "Medium", "Medium Well", "Well Done"];
const MILK_CHOICES = ["Regular", "Oat", "Coconut", "Almond"];

function key(value) {
  return String(value || "").trim().toLowerCase();
}

export function preparationFamily(name) {
  const label = key(name);
  if (!label) return null;
  if (label.includes("burger")) return "burger";
  if (label.includes("steak")) return "steak";
  if (/\beggs?\b/.test(label)) return "egg";
  if (/latte|cappuccino|americano|espresso|mocha|coffee/.test(label)) return "coffee";
  return null;
}

function instruction(groupId, groupName, name, index) {
  return {
    id: `local-draft:${groupId}:${index}`,
    name,
    groupId,
    groupName,
    required: true,
    min: 1,
    max: 1,
    price: 0,
    priceKind: "instruction",
    priceStatus: "no-charge",
    source: "local-draft",
    foodicsId: null,
  };
}

function commercialDraft(groupId, groupName, name, index) {
  return {
    id: `local-draft:${groupId}:${index}`,
    name,
    groupId,
    groupName,
    required: false,
    min: 0,
    max: 1,
    price: null,
    priceKind: "unverified",
    priceStatus: "unverified",
    source: "local-draft",
    foodicsId: null,
    review: "No separate catalogue price. Not charged.",
  };
}

export function applyDraftModifiers(name, modifiers = []) {
  const family = preparationFamily(name);
  const suppressed = modifiers.filter((modifier) => COMBINED_MILK.test(modifier.name || ""));
  const kept = modifiers.filter((modifier) => !COMBINED_MILK.test(modifier.name || ""));
  if (!family) {
    return { modifiers: kept, suppressed, review: suppressed.length ? ["combined_milk_not_split"] : [] };
  }
  const drafts = [];
  const review = [];
  if (family === "burger") {
    drafts.push(...BURGER_DONENESS.map((label, index) => instruction("doneness", "Doneness", label, index)));
  } else if (family === "steak") {
    drafts.push(...STEAK_DONENESS.map((label, index) => instruction("doneness", "Doneness", label, index)));
  } else if (family === "egg") {
    drafts.push(...EGG_DONENESS.map((label, index) => instruction("doneness", "Doneness", label, index)));
  } else if (family === "coffee") {
    drafts.push(...MILK_CHOICES.map((label, index) => ({
      ...commercialDraft("milk", "Milk", label, index),
      required: false,
      replacesRegular: label !== "Regular",
    })));
    drafts.push({
      ...commercialDraft("decaf", "Decaf", "Decaf", 0),
      max: 1,
    });
    review.push(key(name) === "latte" || key(name) === "iced latte" || key(name) === "spanish latte" || key(name) === "iced spanish latte"
      ? "decaf_applicability_likely"
      : "decaf_applicability_review");
    if (suppressed.length) review.push("combined_milk_price_not_copied");
    else review.push("milk_prices_unverified");
  }
  return { modifiers: [...kept, ...drafts], suppressed, review };
}

export function modifierCharge(modifier) {
  if (!modifier) return null;
  if (modifier.priceKind === "instruction") return 0;
  if (modifier.priceStatus === "unverified" || modifier.priceKind === "unverified") return null;
  const price = Number(modifier.price);
  return Number.isFinite(price) ? price : null;
}

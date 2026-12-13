const DRINK_SECTIONS = new Set([
  "Coffee",
  "Fresh Juices",
  "Iced Coffee",
  "Non Alcoholic Cocktails",
  "Soft Drinks",
  "Tea",
]);

const DESSERT_SECTIONS = new Set(["Desserts", "Sweets"]);

const FOOD_SECTIONS = new Set([
  "Add Ons",
  "Eggs",
  "Grains",
  "Mains",
  "Nibbles",
  "Plates",
  "Salads",
  "Sides",
  "Small Plates To Share",
]);

const DRINK_NAME = /\b(coffee|tea|juice|lemonade|cortado|latte|cappuccino|espresso|americano|mocha|cola|soda|water|mocktail|smoothie|kombucha)\b/i;
const FOOD_NAME = /\b(burger|steak|eggs|pasta|risotto|salad|fries|toast|chicken|beef)\b/i;

export function classifyPlacement({ name = "", categorySlug = "", sectionName = "" } = {}) {
  const section = String(sectionName || "").trim();
  const slug = String(categorySlug || "").trim();
  const label = String(name || "").trim();
  const drinkSection = slug === "drinks" || DRINK_SECTIONS.has(section);
  const dessertSection = slug === "desserts" || DESSERT_SECTIONS.has(section);
  const foodSection = FOOD_SECTIONS.has(section);
  if (drinkSection && FOOD_NAME.test(label) && !DRINK_NAME.test(label)) {
    return { station: null, confidence: "review", reason: "food name on a drink placement" };
  }
  if ((dessertSection || foodSection) && DRINK_NAME.test(label) && !drinkSection) {
    return { station: null, confidence: "review", reason: "drink name outside the drink menu" };
  }
  if (drinkSection) return { station: "bar", confidence: "high", reason: "drink placement" };
  if (dessertSection) return { station: "dessert", confidence: "high", reason: "dessert placement" };
  if (foodSection) return { station: "kitchen", confidence: "high", reason: "savory placement" };
  return { station: null, confidence: "review", reason: "menu section is not classified" };
}

export function classifyCatalogue(snapshot) {
  const sections = new Map((snapshot?.sections || []).map((row) => [row.id, row]));
  const categories = new Map((snapshot?.categories || []).map((row) => [row.id, row]));
  return (snapshot?.items || []).map((item) => {
    const section = sections.get(item.section_id);
    const category = section ? categories.get(section.category_id) : null;
    const decision = classifyPlacement({
      name: item.name_en || item.name,
      categorySlug: category?.slug || "",
      sectionName: section?.name_en || "",
    });
    return {
      id: item.id,
      name: item.name_en || item.name || "",
      price: item.price,
      calories: item.calories,
      sectionName: section?.name_en || "",
      categorySlug: category?.slug || "",
      placementGroupId: item.placement_group_id || null,
      ...decision,
    };
  });
}

/**
 * Khobar uses two preparation stations. Coffee is prepared at the Bar.
 * Affogato is one order line with a Kitchen stage and then a Bar stage.
 */

const KITCHEN_SECTIONS = new Set([
  "Add Ons",
  "Desserts",
  "Eggs",
  "Grains",
  "Mains",
  "Nibbles",
  "Plates",
  "Salads",
  "Sides",
  "Small Plates To Share",
  "Sweets",
]);

export const KHOBAR_BAR_SECTIONS = Object.freeze([
  "Coffee",
  "Fresh Juices",
  "Iced Coffee",
  "Non Alcoholic Cocktails",
  "Soft Drinks",
  "Tea",
]);

const BAR_SECTIONS = new Set(KHOBAR_BAR_SECTIONS);

export const AFFOGATO_PRODUCT_IDS = new Set([
  "f70639bb-93bf-4097-aec5-6dbf60c136d4", // Khobar guest menu item
  "976fbef8-f531-409c-99ce-4f6522383894", // Foodics Khobar product (sk-1175)
  "a2c89e95-c087-422f-b360-22cf94f15f77", // Foodics LCN product (sk-2522)
]);

export const AFFOGATO_SKUS = new Set([
  "sk-1175",
  "sk-2522",
]);

function isAffogatoProduct({ id = "", sku = "", name = "" } = {}) {
  const cleanId = String(id || "").trim().toLowerCase();
  const cleanSku = String(sku || "").trim().toLowerCase();
  if (cleanId) return AFFOGATO_PRODUCT_IDS.has(cleanId);
  if (cleanSku) return AFFOGATO_SKUS.has(cleanSku);
  return String(name || "").trim().toLowerCase() === "affogato";
}

export function khobarPreparationStages({ id = "", sku = "", name = "" } = {}) {
  if (!isAffogatoProduct({ id, sku, name })) return null;
  return Object.freeze([
    { position: 1, station: "kitchen", task: "Ice cream and cookie pieces" },
    { position: 2, station: "bar", task: "Coffee" },
  ]);
}

export function khobarAutomaticStation({ id = "", sku = "", name = "", section = "" } = {}) {
  if (khobarPreparationStages({ id, sku, name })) return "kitchen";
  const sectionName = String(section || "").trim();
  if (BAR_SECTIONS.has(sectionName)) return "bar";
  if (KITCHEN_SECTIONS.has(sectionName)) return "kitchen";
  return null;
}

export function preparationLabel(stages = []) {
  if (!stages.length) return null;
  if (stages.some((stage) => stage.status === "cancelled")) return "Cancelled";
  const kitchen = stages.find((stage) => stage.station === "kitchen" || stage.station_code === "kitchen");
  const bar = stages.find((stage) => stage.station === "bar" || stage.station_code === "bar");
  const kitchenStatus = kitchen?.status || "waiting";
  const barStatus = bar?.status || "waiting";
  if (kitchenStatus === "preparing") return "Kitchen preparing";
  if (kitchenStatus !== "complete") return "Waiting for Kitchen";
  if (barStatus === "preparing") return "Bar preparing";
  if (barStatus !== "complete") return "Ready for Bar";
  return "Completed";
}

export function serviceCourse(section) {
  return BAR_SECTIONS.has(String(section || "").trim()) ? "Drinks" : null;
}

export function stageRoleAllowed(role, station) {
  if (["manager", "administrator", "supervisor"].includes(role)) return true;
  if (station === "kitchen" && ["kitchen", "chef"].includes(role)) return true;
  if (station === "bar" && ["bar", "barista", "kitchen", "chef"].includes(role)) return true;
  return false;
}

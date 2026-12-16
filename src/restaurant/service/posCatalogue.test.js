import baseline from "../../catalogue/guest-menu-baseline-khobar.json";
import { buildOrderingCatalogue } from "../catalogueAdapter";
import { catalogueAudit, dedupeOrderableLines, presentLines, sectionGroups } from "./posCatalogue";

test("three King Prawn Rendang cards at 62 SAR collapse to one", () => {
  const lines = [1, 2, 3].map((index) => ({
    itemId: `prawn-${index}`,
    name: "King Prawn Rendang",
    price: 62,
    calories: 472,
    orderable: true,
  }));
  expect(dedupeOrderableLines(lines)).toHaveLength(1);
});

test("all products keeps one card for the same dish at the same price", () => {
  const lines = [
    { itemId: "a", catalogueKey: "a", name: "King Prawn Rendang", price: 120, categoryId: "evening", sectionName: "Mains", sectionSort: 5, orderable: true },
    { itemId: "b", catalogueKey: "a", name: "King Prawn Rendang", price: 120, categoryId: "day", sectionName: "Mains", sectionSort: 5, orderable: true },
    { itemId: "c", catalogueKey: "c", name: "King Prawn Rendang", price: 95, categoryId: "lunch", sectionName: "Small Plates", sectionSort: 2, orderable: true },
  ];
  const unique = dedupeOrderableLines(lines);
  expect(unique).toHaveLength(2);
  expect(unique.find((line) => line.price === 120).itemId).toBe("a");
  const audit = catalogueAudit(lines);
  expect(audit.before).toBe(3);
  expect(audit.after).toBe(2);
  expect(audit.hiddenPlacements).toBe(1);
  expect(audit.ambiguous).toHaveLength(1);
});

test("khobar all products hides repeated placements and keeps priced variants", () => {
  const catalogue = buildOrderingCatalogue(baseline, { branchId: "khobar" });
  const audit = catalogueAudit(catalogue.lines);
  expect(audit.before).toBeGreaterThan(audit.after);
  expect(audit.hiddenPlacements).toBeGreaterThan(0);
  expect(audit.after).toBeGreaterThan(80);
  expect(audit.ambiguous.every((row) => row.name && row.count > 1)).toBe(true);
});

test("menu order follows section sort and alphabetical order inside it", () => {
  const lines = [
    { itemId: "m", name: "Steak", price: 180, categoryId: "evening", sectionName: "Mains", sectionSort: 5 },
    { itemId: "n", name: "Olives", price: 24, categoryId: "evening", sectionName: "Nibbles", sectionSort: 1 },
    { itemId: "h", name: "Halloumi", price: 36, categoryId: "evening", sectionName: "Nibbles", sectionSort: 1 },
  ];
  const shown = presentLines(lines, { categoryId: "evening", sort: "menu" });
  expect(shown.map((line) => line.name)).toEqual(["Halloumi", "Olives", "Steak"]);
  expect(sectionGroups(shown).map((group) => group.name)).toEqual(["Nibbles", "Mains"]);
});

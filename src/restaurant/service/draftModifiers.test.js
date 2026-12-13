import baseline from "../../catalogue/guest-menu-baseline-khobar.json";
import { buildOrderingCatalogue } from "../catalogueAdapter";
import { applyDraftModifiers, preparationFamily } from "./draftModifiers";

test("doneness follows the owner rules and does not invent a price", () => {
  expect(preparationFamily("Truffle Burger")).toBe("burger");
  const burger = applyDraftModifiers("Truffle Burger", []);
  expect(burger.modifiers.map((row) => row.name)).toEqual(["Medium Well", "Well Done"]);
  expect(burger.modifiers.every((row) => row.priceKind === "instruction" && row.price === 0)).toBe(true);
  expect(burger.modifiers.some((row) => row.name === "Rare")).toBe(false);

  const steak = applyDraftModifiers("Black Angus Steak Au Poivre", []);
  expect(steak.modifiers.map((row) => row.name)).toEqual(["Rare", "Medium Rare", "Medium", "Medium Well", "Well Done"]);

  const eggs = applyDraftModifiers("2 Eggs Any Style", [{ id: "fried", name: "Fried", groupId: "egg_preparation", price: 0 }]);
  expect(eggs.modifiers.map((row) => row.name)).toEqual(["Fried", "Runny", "Medium", "Medium Well", "Well Done"]);
});

test("coffee milk choices stay separate and the combined upgrade is not reused as a price", () => {
  const latte = applyDraftModifiers("Latte", [{
    id: "combined",
    name: "Milk Upgrade (Almond, Oat, Coconut)",
    price: 6,
  }]);
  expect(latte.modifiers.map((row) => row.name)).toEqual(["Regular", "Oat", "Coconut", "Almond", "Decaf"]);
  expect(latte.suppressed).toHaveLength(1);
  expect(latte.modifiers.every((row) => row.price == null && row.foodicsId == null)).toBe(true);
  expect(JSON.stringify(latte.modifiers)).not.toContain("6");
});

test("the Khobar catalogue exposes the draft rules without copying the combined milk price", () => {
  const catalogue = buildOrderingCatalogue(baseline, { branchId: "khobar" });
  const burger = catalogue.lines.find((line) => line.name === "Truffle Burger");
  expect(burger.modifiers.filter((row) => row.groupId === "doneness").map((row) => row.name)).toEqual(["Medium Well", "Well Done"]);
  const latte = catalogue.lines.find((line) => line.name === "Latte");
  expect(latte.modifiers.some((row) => /Milk Upgrade/.test(row.name))).toBe(false);
  expect(latte.modifiers.find((row) => row.name === "Oat").price).toBeNull();
  expect(latte.modifiers.find((row) => row.name === "Decaf").foodicsId).toBeNull();
});

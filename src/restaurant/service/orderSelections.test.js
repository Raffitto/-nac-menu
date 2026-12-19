import { splitDraftInstructions } from "../../../scripts/local-restaurant/orderSelections.mjs";

test("local draft milk and doneness become notes and are not priced", () => {
  const latte = splitDraftInstructions({ name: "Latte" }, ["local-draft:milk:1", "local-draft:decaf:0"]);
  expect(latte).toEqual({ ok: true, modifierIds: [], instruction: "Milk: Oat. Decaf" });

  const eggs = splitDraftInstructions({ name: "Scrambled Eggs" }, ["local-draft:doneness:1"]);
  expect(eggs).toEqual({ ok: true, modifierIds: [], instruction: "Doneness: Medium" });
});

test("a milk choice on a food item is refused", () => {
  const eggs = splitDraftInstructions({ name: "Scrambled Eggs" }, ["local-draft:milk:1"]);
  expect(eggs.ok).toBe(false);
  expect(eggs.reason).toBe("modifier_not_available");
});

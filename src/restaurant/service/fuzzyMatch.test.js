import { fuzzyMatch } from "./fuzzyMatch";

test("guest and product search still match with one wrong or missing letter", () => {
  expect(fuzzyMatch("Maha", "Mha")).toBe(true);
  expect(fuzzyMatch("Maha", "Maba")).toBe(true);
  expect(fuzzyMatch("Greek Yogurt", "Yogrt")).toBe(true);
  expect(fuzzyMatch("Maha", "Omar")).toBe(false);
  expect(fuzzyMatch("Omar", "Mha")).toBe(false);
  expect(fuzzyMatch("Hadi", "Mha")).toBe(false);
});

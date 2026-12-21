import { firstGuestName, rectsOverlap } from "./guestLabelFit";

test("fitted floor labels keep the first name only", () => {
  expect(firstGuestName("Maha Alami")).toBe("Maha");
  expect(firstGuestName("Walk-in")).toBe("Walk-in");
});

test("a guest label that crosses a neighbouring table counts as a collision", () => {
  const label = { left: 40, right: 78, top: 50, bottom: 64 };
  const neighbour = { left: 70, right: 96, top: 48, bottom: 74 };
  const clear = { left: 110, right: 136, top: 48, bottom: 74 };
  expect(rectsOverlap(label, neighbour)).toBe(true);
  expect(rectsOverlap(label, clear)).toBe(false);
});

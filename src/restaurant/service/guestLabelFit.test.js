import { firstGuestName, labelCrossesZone, rectsOverlap, shortGuestName, shorterGuestName, tinyGuestName } from "./guestLabelFit";
import { zonesFromPlan } from "./floorGeometry";
import { KHOBAR_ZONES } from "../layouts/khobarFloor";

test("fitted floor labels keep the first name only", () => {
  expect(firstGuestName("Maha Alami")).toBe("Maha");
  expect(firstGuestName("Walk-in")).toBe("Walk-in");
});

test("a fitted label can shorten a long first name", () => {
  expect(shortGuestName("Walk-in")).toBe("Walk");
  expect(shortGuestName("Dina")).toBe("Dina");
  expect(shorterGuestName("Maha")).toBe("Mah");
  expect(tinyGuestName("Maha")).toBe("Ma");
});

test("a guest label that crosses a neighbouring table counts as a collision", () => {
  const label = { left: 40, right: 78, top: 50, bottom: 64 };
  const neighbour = { left: 70, right: 96, top: 48, bottom: 74 };
  const clear = { left: 110, right: 136, top: 48, bottom: 74 };
  expect(rectsOverlap(label, neighbour)).toBe(true);
  expect(rectsOverlap(label, clear)).toBe(false);
});

test("zone titles keep an open anchor and a name across a zone edge counts as a crossing", () => {
  const zones = zonesFromPlan(KHOBAR_ZONES);
  expect(zones.every((zone) => Number.isFinite(zone.labelX) && Number.isFinite(zone.labelY))).toBe(true);
  const world = { left: 0, top: 0, width: 100, height: 100 };
  const waiting = zones.find((zone) => zone.id === "waiting");
  const outdoor = zones.find((zone) => zone.id === "outdoor-mid");
  expect(labelCrossesZone(
    { left: 24, right: 34, top: 28, bottom: 32 },
    world,
    zones,
    { x: 36, y: 28 },
  )).toBe(true);
  expect(labelCrossesZone(
    { left: waiting.labelX, right: waiting.labelX + 8, top: 30, bottom: 34 },
    world,
    zones,
    { x: 12, y: 30 },
  )).toBe(false);
  expect(outdoor.labelX).toBeGreaterThan(40);
});

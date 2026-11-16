import {
  addOutlinePoint,
  alignTablesTo,
  arrangeTables,
  closeOutline,
  deleteZoneVertex,
  distributeTables,
  insertZoneVertex,
  moveTables,
  moveZoneSegment,
  moveZoneVertex,
  zonesFromPlan,
} from "./floorGeometry";

const tables = [
  { id: "a", label: "1", x: 10, y: 10, w: 4, h: 4 },
  { id: "b", label: "2", x: 30, y: 18, w: 4, h: 4 },
  { id: "c", label: "3", x: 50, y: 24, w: 4, h: 4 },
];

test("a closed outline needs three points and keeps the drawn vertices", () => {
  let outline = addOutlinePoint(null, { x: 10, y: 10 });
  outline = addOutlinePoint(outline, { x: 40, y: 12 });
  expect(closeOutline(outline).ok).toBe(false);
  outline = addOutlinePoint(outline, { x: 28, y: 40 });
  const closed = closeOutline(outline);
  expect(closed.ok).toBe(true);
  expect(closed.outline.closed).toBe(true);
  expect(closed.outline.points).toHaveLength(3);
});

test("existing wall corners stay connected when a shared vertex moves", () => {
  const zones = zonesFromPlan([
    { id: "indoor", name: "Indoor", points: "4,4 14,4 14,14 4,14" },
    { id: "bar", name: "Bar", points: "14,4 24,4 24,14 14,14" },
  ]);
  const moved = moveZoneVertex(zones, "indoor", 1, { x: 16, y: 6 });
  expect(moved.find((zone) => zone.id === "indoor").points[1]).toEqual({ x: 16, y: 6 });
  expect(moved.find((zone) => zone.id === "bar").points[0]).toEqual({ x: 16, y: 6 });
  const segment = moveZoneSegment(moved, "indoor", 0, 0, 2);
  expect(segment.find((zone) => zone.id === "indoor").points[0].y).toBe(6);
  const inserted = insertZoneVertex(zones, "indoor", 0);
  expect(inserted.find((zone) => zone.id === "indoor").points).toHaveLength(5);
  const trimmed = deleteZoneVertex(inserted, "indoor", 1);
  expect(trimmed.ok).toBe(true);
  const three = deleteZoneVertex(trimmed.zones, "indoor", 0);
  expect(three.ok).toBe(true);
  expect(deleteZoneVertex(three.zones, "indoor", 0).ok).toBe(false);
});

test("alignment, distribution, and grid arrangement keep table identities", () => {
  const aligned = alignTablesTo(tables, ["a", "b", "c"], "left");
  expect(aligned.ok).toBe(true);
  expect(aligned.tables.map((table) => table.x)).toEqual([10, 10, 10]);
  expect(aligned.tables.map((table) => table.id)).toEqual(["a", "b", "c"]);

  const spread = distributeTables(tables, ["a", "b", "c"], "horizontal");
  expect(spread.ok).toBe(true);
  expect(spread.tables.find((table) => table.id === "b").x).toBe(30);

  const grid = arrangeTables(tables, ["a", "b", "c"], { columns: 2, gapX: 10, gapY: 12, originX: 8, originY: 12 });
  expect(grid.tables.find((table) => table.id === "c")).toMatchObject({ x: 8, y: 24 });
  expect(moveTables(tables, ["a"], 5, 0).find((table) => table.id === "a").x).toBe(15);
  expect(moveTables(tables, ["a"], 5, 0).find((table) => table.id === "b").x).toBe(30);
});

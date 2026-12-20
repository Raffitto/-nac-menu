import { KHOBAR_TABLES } from "../layouts/khobarFloor";
import { activeLayout, defaultLayoutDocument } from "./layoutDocument";
import {
  TARGET_GAP,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  separateTableTargets,
  tableExtent,
  tableKey,
} from "./floorHitTargets";

function overlappingPairs(tables, targets) {
  const pairs = [];
  tables.forEach((a, index) => {
    tables.slice(index + 1).forEach((b) => {
      const pa = targets.get(tableKey(a));
      const pb = targets.get(tableKey(b));
      const ea = tableExtent(a);
      const eb = tableExtent(b);
      if (Math.abs(pa.x - pb.x) < (ea.w + eb.w) / 2 && Math.abs(pa.y - pb.y) < (ea.h + eb.h) / 2) {
        pairs.push(`${a.label}/${b.label}`);
      }
    });
  });
  return pairs;
}

const KNOWN_CROWDS = [["19", "20"], ["27", "102"], ["27", "104"], ["27", "105"], ["28", "101"], ["28", "103"]];

test("the default Khobar layout has crowded table pairs at their true positions", () => {
  const tables = activeLayout(defaultLayoutDocument()).tables;
  const truth = new Map(tables.map((table) => [tableKey(table), {
    x: (table.x / 100) * WORLD_WIDTH,
    y: (table.y / 100) * WORLD_HEIGHT,
  }]));
  const crowded = overlappingPairs(tables, truth);
  KNOWN_CROWDS.forEach(([a, b]) => expect(crowded).toContain(`${a}/${b}`));
});

test("every default Khobar table gets its own click target with no table-to-table overlap", () => {
  const tables = activeLayout(defaultLayoutDocument()).tables;
  const targets = separateTableTargets(tables);
  expect(targets.size).toBe(tables.length);
  expect(overlappingPairs(tables, targets)).toEqual([]);
  tables.forEach((table) => {
    const target = targets.get(tableKey(table));
    const extent = tableExtent(table);
    expect(target.x - extent.w / 2).toBeGreaterThanOrEqual(0);
    expect(target.y - extent.h / 2).toBeGreaterThanOrEqual(0);
    expect(target.x + extent.w / 2).toBeLessThanOrEqual(WORLD_WIDTH);
    expect(target.y + extent.h / 2).toBeLessThanOrEqual(WORLD_HEIGHT);
  });
});

test("separation is deterministic and only moves tables that were crowded", () => {
  const tables = activeLayout(defaultLayoutDocument()).tables;
  const first = separateTableTargets(tables);
  const second = separateTableTargets([...tables].reverse());
  tables.forEach((table) => {
    expect(second.get(tableKey(table))).toEqual(first.get(tableKey(table)));
  });
  const displaced = tables.filter((table) => first.get(tableKey(table)).displaced).map((table) => table.label).sort();
  ["19", "20", "27", "28", "101", "102", "103", "104", "105"].forEach((label) => expect(displaced).toContain(label));
  expect(tables.length - displaced.length).toBeGreaterThan(30);
  tables.forEach((table) => {
    const target = first.get(tableKey(table));
    expect(target.shift).toBeLessThan(60);
    expect(target.anchorX).toBeCloseTo((table.x / 100) * WORLD_WIDTH, 6);
    expect(target.anchorY).toBeCloseTo((table.y / 100) * WORLD_HEIGHT, 6);
  });
});

test("separation never changes the tables it is given", () => {
  const tables = activeLayout(defaultLayoutDocument()).tables;
  const before = JSON.stringify(tables);
  separateTableTargets(tables);
  expect(JSON.stringify(tables)).toBe(before);
});

test("stacked tables from a manager edit are pulled apart and stay inside the floor", () => {
  const base = { shape: "round", w: 4.4, h: 4.4, rotation: 0 };
  const stacked = [
    { ...base, id: "a", label: "A", x: 50, y: 50 },
    { ...base, id: "b", label: "B", x: 50, y: 50 },
    { ...base, id: "c", label: "C", x: 50, y: 50 },
    { ...base, id: "d", label: "D", x: 3, y: 2 },
    { ...base, id: "e", label: "E", x: 97, y: 99 },
  ];
  const targets = separateTableTargets(stacked);
  expect(overlappingPairs(stacked, targets)).toEqual([]);
  stacked.forEach((table) => {
    const target = targets.get(table.id);
    expect(target.x).toBeGreaterThan(0);
    expect(target.y).toBeGreaterThan(0);
    expect(target.x).toBeLessThan(WORLD_WIDTH);
    expect(target.y).toBeLessThan(WORLD_HEIGHT);
  });
  expect(targets.get("a").displaced || targets.get("b").displaced || targets.get("c").displaced).toBe(true);
  expect(TARGET_GAP).toBeGreaterThan(0);
});

test("the Khobar reference list keeps every table label unique so keys stay stable", () => {
  expect(new Set(KHOBAR_TABLES.map((table) => table.label)).size).toBe(KHOBAR_TABLES.length);
});

import {
  KHOBAR_TABLES,
  KHOBAR_UNPLACED_TABLES,
  KHOBAR_VERIFIED_CAPACITY,
  KHOBAR_ZONES,
  clampZoom,
  verifiedCapacity,
  windowSlots,
} from "../layouts/khobarFloor";
import { activeLayout, defaultLayoutDocument } from "./layoutDocument";
import { separateTableTargets, tableExtent } from "./floorHitTargets";

test("the Khobar map matches the SevenRooms floor reference and does not invent seats", () => {
  const labels = KHOBAR_TABLES.map((table) => table.label);
  ["10", "12", "14", "19", "22", "28", "45", "48", "49", "50", "60", "101", "105"].forEach((label) => {
    expect(labels).toContain(label);
  });
  expect(new Set(labels).size).toBe(labels.length);
  expect(KHOBAR_TABLES.every((table) => table.seats == null)).toBe(true);
  expect(KHOBAR_TABLES).toHaveLength(49);
  expect(Object.keys(KHOBAR_VERIFIED_CAPACITY)).toHaveLength(56);
  expect(verifiedCapacity("15")).toEqual({ min: 4, max: 7, area: "indoor" });
  expect(verifiedCapacity("101")).toEqual({ min: 1, max: 1, area: "bar" });
  expect([...KHOBAR_UNPLACED_TABLES].sort()).toEqual(["1030", "1040", "1050", "106", "29", "36", "99"]);
  KHOBAR_TABLES.forEach((table) => {
    expect(verifiedCapacity(table.label)?.area).toBe(table.zone);
  });
  expect(KHOBAR_TABLES.find((table) => table.label === "34")).toMatchObject({ shape: "square", rotation: 45 });
  expect(KHOBAR_TABLES.find((table) => table.label === "32").rotation).toBe(45);
  expect(KHOBAR_TABLES.find((table) => table.label === "40").rotation).toBe(45);
  expect(KHOBAR_TABLES.find((table) => table.label === "48").shape).toBe("booth");
  expect(KHOBAR_TABLES.find((table) => table.label === "49").shape).toBe("booth");
  expect(KHOBAR_TABLES.find((table) => table.label === "47").shape).toBe("booth");
  expect(KHOBAR_TABLES.find((table) => table.label === "50").shape).toBe("square");
  expect(KHOBAR_TABLES.find((table) => table.label === "24").shape).toBe("round");
  expect(KHOBAR_TABLES.find((table) => table.label === "102").x).toBeLessThan(KHOBAR_TABLES.find((table) => table.label === "105").x);
  expect(KHOBAR_TABLES.find((table) => table.label === "30").y).toBeLessThan(KHOBAR_TABLES.find((table) => table.label === "15").y);
  expect(KHOBAR_TABLES.find((table) => table.label === "60").zone).toBe("outdoor");
  expect(KHOBAR_ZONES.map((zone) => zone.name)).toEqual(
    expect.arrayContaining(["Outdoor", "Waiting area", "Indoor", "Bar", "Kitchen"]),
  );
  expect(windowSlots("morning")).toContain("09:30");
  expect(windowSlots("evening")).toContain("19:30");
  expect(clampZoom(9)).toBe(2.4);
  expect(clampZoom(0.05)).toBe(0.2);
});

test("crowded Khobar tables keep their physical positions and verified seats while their click targets separate", () => {
  const physical = {
    "19": [29, 56], "20": [38, 50], "26": [66, 69], "27": [66, 76], "28": [66, 86],
    "101": [39.5, 62], "102": [34, 62], "103": [45, 62], "104": [50.5, 62], "105": [56, 62],
  };
  Object.entries(physical).forEach(([label, [x, y]]) => {
    expect(KHOBAR_TABLES.find((table) => table.label === label)).toMatchObject({ x, y });
  });
  expect(verifiedCapacity("101")).toEqual({ min: 1, max: 1, area: "bar" });

  const tables = activeLayout(defaultLayoutDocument()).tables;
  const targets = separateTableTargets(tables);
  expect(tables.map((table) => table.id)).toEqual(KHOBAR_TABLES.map((table) => `khobar:${table.label}`));
  ["19/20", "23/24", "102/101", "26/27"].forEach((pair) => {
    const [a, b] = pair.split("/").map((label) => targets.get(`khobar:${label}`));
    const ta = tables.find((table) => table.label === pair.split("/")[0]);
    const tb = tables.find((table) => table.label === pair.split("/")[1]);
    const ea = tableExtent(ta);
    const eb = tableExtent(tb);
    const separate = Math.abs(a.x - b.x) >= (ea.w + eb.w) / 2 || Math.abs(a.y - b.y) >= (ea.h + eb.h) / 2;
    expect(separate).toBe(true);
  });
  KHOBAR_TABLES.forEach((reference, index) => {
    expect(tables[index]).toMatchObject({ label: reference.label, x: reference.x, y: reference.y });
  });
});

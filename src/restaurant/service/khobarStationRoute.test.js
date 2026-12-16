import fs from "fs";
import path from "path";
import { khobarAutomaticStation, khobarPreparationStages, preparationLabel, serviceCourse, stageRoleAllowed } from "./khobarStationRoute";

test("Khobar food stays in the kitchen, drinks go to the bar, and affogato has two stages", () => {
  const catalogue = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/catalogue/guest-menu-baseline-khobar.json"), "utf8"));
  const sections = new Map(catalogue.sections.map((section) => [section.id, section.name_en]));
  const counts = { kitchen: 0, bar: 0, affogato: 0 };
  catalogue.items.forEach((item) => {
    const section = sections.get(item.section_id);
    if (khobarPreparationStages({ name: item.name_en })) counts.affogato += 1;
    else if (khobarAutomaticStation({ name: item.name_en, section }) === "bar") counts.bar += 1;
    else if (khobarAutomaticStation({ name: item.name_en, section }) === "kitchen") counts.kitchen += 1;
  });
  expect(catalogue.items).toHaveLength(190);
  expect(counts).toEqual({ kitchen: 140, bar: 49, affogato: 1 });
  expect(khobarPreparationStages({ name: "Affogato" })).toEqual([
    { position: 1, station: "kitchen", task: "Ice cream and cookie pieces" },
    { position: 2, station: "bar", task: "Coffee" },
  ]);
  expect(khobarPreparationStages({ id: "f70639bb-93bf-4097-aec5-6dbf60c136d4", name: "Affogato" })).toEqual([
    { position: 1, station: "kitchen", task: "Ice cream and cookie pieces" },
    { position: 2, station: "bar", task: "Coffee" },
  ]);
  expect(khobarPreparationStages({ id: "976fbef8-f531-409c-99ce-4f6522383894", name: "Affogato" })).toEqual([
    { position: 1, station: "kitchen", task: "Ice cream and cookie pieces" },
    { position: 2, station: "bar", task: "Coffee" },
  ]);
  expect(khobarPreparationStages({ id: "unrelated-product-id", name: "Affogato" })).toBeNull();
  expect(khobarAutomaticStation({ id: "unrelated-product-id", name: "Affogato", section: "Sweets" })).toBe("kitchen");
  expect(khobarAutomaticStation({ name: "Latte", section: "Coffee" })).toBe("bar");
  expect(khobarAutomaticStation({ name: "Coca Cola", section: "Soft Drinks" })).toBe("bar");
  expect(preparationLabel([{ station: "kitchen", status: "waiting" }, { station: "bar", status: "waiting" }])).toBe("Waiting for Kitchen");
  expect(preparationLabel([{ station: "kitchen", status: "complete" }, { station: "bar", status: "waiting" }])).toBe("Ready for Bar");
  expect(preparationLabel([{ station: "kitchen", status: "complete" }, { station: "bar", status: "complete" }])).toBe("Completed");
  expect(preparationLabel([{ station: "kitchen", status: "complete" }, { station: "bar", status: "cancelled" }])).toBe("Cancelled");
  expect(stageRoleAllowed("barista", "bar")).toBe(true);
  expect(stageRoleAllowed("barista", "kitchen")).toBe(false);
  expect(stageRoleAllowed("kitchen", "bar")).toBe(true);
  expect(stageRoleAllowed("chef", "bar")).toBe(true);
  expect(stageRoleAllowed("bar", "bar")).toBe(true);
  expect(serviceCourse("Fresh Juices")).toBe("Drinks");
  expect(serviceCourse("Mains")).toBe(null);
  expect(stageRoleAllowed("manager", "bar")).toBe(true);
});

import baseline from "../../catalogue/guest-menu-baseline-khobar.json";
import { classifyCatalogue, classifyPlacement } from "./stationPolicy";

const rows = classifyCatalogue(baseline);
const byId = new Map(rows.map((row) => [row.id, row]));

test("owner examples route from their verified menu placement", () => {
  expect(byId.get("04e01f2f-3a41-45f3-994e-334f943d3217").station).toBe("kitchen");
  expect(byId.get("3607e22e-54b6-4ac6-b8c5-f6148417c039").station).toBe("kitchen");
  expect(byId.get("645257f0-d51e-45ea-bdb4-5fc21e77a6d1").station).toBe("bar");
  expect(byId.get("52a8053b-1d57-48ef-bdab-63d867a7b8e1").station).toBe("kitchen");
  expect(byId.get("36041397-06dc-48e9-89eb-2696dfd7b50a").station).toBe("bar");
  expect(byId.get("add71ee5-cf62-4590-b1d7-f8c901ccd9e5").station).toBe("kitchen");
  expect(byId.get("d5c674f0-0178-4d71-8eb4-c2e33ef34e90").station).toBe("kitchen");
  expect(byId.get("69f53938-7a6d-4af1-ae9e-ffed0e6e0648").station).toBe("kitchen");
  expect(byId.get("040bd690-2840-430e-8546-8527a0e21fb9").station).toBe("kitchen");
  expect(byId.get("dcbd515d-a7d2-4778-ab5a-947a6ca76088").station).toBe("kitchen");
  expect(byId.get("a8b27a1a-4f3f-461b-b924-a2a6c223f1f5").station).toBe("kitchen");
  expect(byId.get("7b879a69-8d4d-4853-8bea-544266c9cf61").station).toBe("kitchen");
  expect(byId.get("c7de41e9-3b33-4a23-b47f-63c76436587a").station).toBe("kitchen");
  expect(byId.get("a6070000-0000-4000-8000-000000000006").station).toBe("dessert");
  expect(byId.get("b4f85741-7a5c-44eb-8296-39833029f6aa").station).toBe("dessert");
  expect(byId.get("d666b82f-30fb-4453-8fdf-3d83871641d5").station).toBe("dessert");
  expect(byId.get("09553dff-7c0e-4255-ae8a-9c5e5bd57301")).toMatchObject({
    station: "kitchen",
    name: "Big NAC",
  });
});

test("a drink name on a savory section is left for review", () => {
  expect(classifyPlacement({
    name: "House Lemonade",
    categorySlug: "evening",
    sectionName: "Mains",
  })).toMatchObject({ station: null, confidence: "review" });
});

test("every Khobar placement is classified or explicitly flagged", () => {
  expect(rows).toHaveLength(190);
  expect(rows.every((row) => row.confidence === "high" || row.confidence === "review")).toBe(true);
  expect(rows.filter((row) => row.confidence === "review").map((row) => row.name)).toEqual([]);
});

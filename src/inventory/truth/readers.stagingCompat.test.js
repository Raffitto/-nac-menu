import { readRecipeGraphInputs } from "./readers";

describe("readRecipeGraphInputs staging schema compatibility", () => {
  test("falls back cleanly when inventory_recipes.name_en and inventory_recipe_versions.documentation are missing (42703)", async () => {
    const mockClient = {
      from(table) {
        return {
          select(cols) {
            const chain = {
              or() { return chain; },
              in() { return chain; },
              order() { return chain; },
              range(from) {
                if (from > 0) return Promise.resolve({ data: [], error: null });
                if (table === "inventory_recipes") {
                  if (cols.includes("name_en")) {
                    return Promise.resolve({
                      data: null,
                      error: { code: "42703", message: "column inventory_recipes.name_en does not exist" },
                    });
                  }
                  return Promise.resolve({
                    data: [
                      {
                        id: "rec-1",
                        name: "Burrata",
                        normalized_name: "burrata",
                        recipe_type: "menu_item",
                        menu_item_id: "menu-1",
                        branch_id: "khobar",
                        output_quantity: 1,
                        output_unit: "each",
                        active: true,
                      },
                    ],
                    error: null,
                  });
                }
                if (table === "inventory_recipe_versions") {
                  if (cols.includes("documentation")) {
                    return Promise.resolve({
                      data: null,
                      error: { code: "42703", message: "column inventory_recipe_versions.documentation does not exist" },
                    });
                  }
                  return Promise.resolve({
                    data: [{ id: "ver-1", recipe_id: "rec-1", version_number: 1, status: "active", yield_percentage: 100 }],
                    error: null,
                  });
                }
                return Promise.resolve({ data: [], error: null });
              },
            };
            return chain;
          },
        };
      },
    };

    const result = await readRecipeGraphInputs(mockClient, { branchId: "khobar" });
    expect(result.error).toBeNull();
    expect(result.complete).toBe(true);
    expect(result.recipes).toHaveLength(1);
    expect(result.recipes[0].name_en).toBe("Burrata");
    expect(result.versions).toHaveLength(1);
    expect(result.versions[0].documentation).toEqual({});
  });
});

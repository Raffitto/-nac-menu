jest.mock("./supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

import { supabase } from "./supabase";
import { fetchInventoryTruthFoundation } from "./inventoryTruthApi";

describe("fetchInventoryTruthFoundation staging schema compatibility", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("falls back cleanly when inventory_recipes.name_en is missing (42703) and keeps unavailable counts as unavailable, not zero", async () => {
    supabase.from.mockImplementation((table) => ({
      select: jest.fn((cols) => {
        if (table === "inventory_recipes") {
          const resolveResult = () => {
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
          };
          return {
            or: jest.fn(resolveResult),
            then: (onFulfilled, onRejected) => resolveResult().then(onFulfilled, onRejected),
          };
        }
        if (table === "inventory_movements" || table === "inventory_stock_counts") {
          const errResult = Promise.resolve({
            data: null,
            count: null,
            error: { code: "42P01", message: "relation does not exist" },
          });
          const chain = {
            eq: jest.fn(() => chain),
            limit: jest.fn(() => errResult),
          };
          return chain;
        }
        const okResult = Promise.resolve({ data: [], error: null });
        const chain = {
          or: jest.fn(() => okResult),
          eq: jest.fn(() => okResult),
          then: (onFulfilled, onRejected) => okResult.then(onFulfilled, onRejected),
        };
        return chain;
      }),
    }));

    const foundation = await fetchInventoryTruthFoundation({
      branchId: "khobar",
      rbacProfile: { authenticated: true, allBranches: false, branchScope: "khobar" },
    });

    expect(foundation.recipes).toHaveLength(1);
    expect(foundation.recipes[0].name_en).toBe("Burrata");
    expect(foundation.sourcePresence.movements).toBe("unavailable");
    expect(foundation.sourcePresence.postedStockCounts).toBe("unavailable");
  });
});

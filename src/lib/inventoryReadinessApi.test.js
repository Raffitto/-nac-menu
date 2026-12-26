import { fetchVersionAuditRows, INVENTORY_READINESS_SELECTS } from "./inventoryReadinessApi";

describe("inventory readiness query contracts", () => {
  test("readiness selects are explicit and never star", () => {
    expect(Object.values(INVENTORY_READINESS_SELECTS).every((value) => !value.includes("*"))).toBe(true);
    expect(INVENTORY_READINESS_SELECTS.VERSION_AUDIT_SELECT).toContain("status");
    expect(INVENTORY_READINESS_SELECTS.RECEIPT_LINE_SELECT).toContain("unit_cost_canonical");
    expect(INVENTORY_READINESS_SELECTS.INVOICE_LINE_SELECT).toContain("conversion_factor");
  });

  test("fetchVersionAuditRows falls back to created_at when inventory_recipe_versions.updated_at is missing (42703)", async () => {
    const selects = [];
    const mockClient = {
      from: jest.fn((table) => {
        expect(table).toBe("inventory_recipe_versions");
        return {
          select: jest.fn((cols) => {
            selects.push(cols);
            if (cols.includes("updated_at")) {
              return Promise.resolve({
                data: null,
                error: { code: "42703", message: "column inventory_recipe_versions.updated_at does not exist" },
              });
            }
            return Promise.resolve({
              data: [
                { id: "v1", recipe_id: "r1", version_number: 1, status: "active", yield_percentage: 100, created_at: "2026-08-01T09:00:00Z" },
                { id: "v2", recipe_id: "r2", version_number: 1, status: "draft", yield_percentage: 100, created_at: null },
              ],
              error: null,
            });
          }),
        };
      }),
    };

    const rows = await fetchVersionAuditRows(mockClient);
    expect(selects).toHaveLength(2);
    expect(selects[1]).toContain("created_at");
    expect(selects[1]).not.toContain("updated_at");
    expect(rows).toEqual([
      {
        id: "v1",
        recipe_id: "r1",
        version_number: 1,
        status: "active",
        yield_percentage: 100,
        created_at: "2026-08-01T09:00:00Z",
        updated_at: "2026-08-01T09:00:00Z",
        documentation: {},
      },
      {
        id: "v2",
        recipe_id: "r2",
        version_number: 1,
        status: "draft",
        yield_percentage: 100,
        created_at: null,
        updated_at: null,
        documentation: {},
      },
    ]);
  });
});

import { fetchWeeklyDashboardIngestionAudit } from "./weeklyDashboardIngestionAudit";

describe("fetchWeeklyDashboardIngestionAudit", () => {
  test("queries ask_nac_structured_facts instead of non-existent ask_nac_vault_structured_facts", async () => {
    const queriedTables = [];

    const supabase = {
      from: jest.fn((table) => {
        queriedTables.push(table);
        if (table === "ask_nac_drive_sync_folders") {
          return {
            select: () => ({
              or: () => Promise.resolve({
                data: [{ id: "folder-1", branch_id: "khobar", auto_ingest: true }],
                error: null,
              }),
            }),
          };
        }
        if (table === "ask_nac_files") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({
                  data: [{ id: "file-1", searchable: true, search_status: "indexed" }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "ask_nac_structured_facts") {
          return {
            select: () => ({
              in: () => ({
                in: () => ({
                  limit: () => Promise.resolve({
                    data: [
                      {
                        metric_key: "total_sales",
                        metric_value: 125000,
                        dimensions: {},
                        period_start: "2026-12-14",
                        period_end: "2026-12-20",
                        file_id: "file-1",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "ask_nac_drive_sync_runs") {
          return {
            select: () => ({
              in: () => ({
                order: () => ({
                  limit: () => Promise.resolve({
                    data: [{ discovered_count: 1, downloaded_count: 1, extracted_count: 1, indexed_count: 1 }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table queried: ${table}`);
      }),
    };

    const result = await fetchWeeklyDashboardIngestionAudit(supabase, { branchId: "khobar" });

    expect(queriedTables).toContain("ask_nac_structured_facts");
    expect(queriedTables).not.toContain("ask_nac_vault_structured_facts");
    expect(result.structuredFactCount).toBe(1);
    expect(result.exampleExecutiveInsights).toHaveLength(1);
    expect(result.exampleExecutiveInsights[0].value).toBe(125000);
  });
});

import {
  classifyCoverage,
  fetchOperationalCoverage,
  summarizeCoverage,
  wastageFromMovements,
} from "./operationalCoverageService";

function createMockSupabase({ handlers = {} } = {}) {
  return {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        then(resolve, reject) {
          const fn = handlers[table];
          const res = fn ? fn() : { data: [], error: null };
          return Promise.resolve(res).then(resolve, reject);
        },
      };
      return chain;
    },
  };
}

describe("operationalCoverageService", () => {
  test("classifies missing feeds as Unavailable, never as fresh zero", () => {
    expect(classifyCoverage({ available: false }).state).toBe("unavailable");
    expect(classifyCoverage({ failed: true }).state).toBe("unavailable");
    expect(classifyCoverage({ rowCount: 0, latestDate: null }).state).toBe("unavailable");
    expect(classifyCoverage({ latestDate: "2026-12-25", asOfDate: "2026-12-26" }).state).toBe("fresh");
    expect(classifyCoverage({ latestDate: "2026-11-12", asOfDate: "2026-12-26" }).state).toBe("stale");
    expect(classifyCoverage({ latestDate: "2026-12-25", asOfDate: "2026-12-26", unreconciled: true }).state).toBe("unreconciled");
  });

  test("wastage stays Unavailable when movements cannot be read, and 0 only when waste rows are verified absent", () => {
    expect(wastageFromMovements(null).value).toBeNull();
    expect(wastageFromMovements([]).value).toBeNull();
    expect(wastageFromMovements([
      { movement_type: "purchase", total_cost: 12, business_date: "2026-12-20" },
    ], { asOfDate: "2026-12-21" }).value).toBe(0);
  });

  test("surfaces populated sources and keeps SevenRooms Unavailable", async () => {
    const client = createMockSupabase({
      handlers: {
        commerce_dataset_freshness: () => ({
          data: [{ dataset: "orders", data_through: "2026-12-25" }],
          error: null,
        }),
        commerce_orders: () => ({
          data: [{ business_date: "2026-12-25", status: "completed", net_sales: 115 }],
          error: null,
        }),
        commerce_reconciliation: () => ({
          data: [{ business_date: "2026-11-12", cash_up_sales: 10, foodics_sales: 11 }],
          error: null,
        }),
        google_review_snapshots: () => ({
          data: [{ snapshot_date: "2026-12-24", rating: 4.6, review_count: 120 }],
          error: null,
        }),
        review_events: () => ({ data: [{ created_at: "2026-12-24", branch_id: "khobar" }], error: null }),
        review_portal_staff: () => ({ data: [{ employee_name: "Nora", url_slug: "nora" }], error: null }),
        inventory_invoices: () => ({ data: [{ invoice_date: "2026-12-18", invoice_number: "INV-1" }], error: null }),
        inventory_recipes: () => ({ data: [{ name: "Big NAC", active: true }], error: null }),
        inventory_ingredients: () => ({ data: [{ canonical_name: "Beef" }], error: null }),
        inventory_movements: () => ({
          data: [{ movement_type: "waste", total_cost: 20, business_date: "2026-09-30" }],
          error: null,
        }),
        ask_nac_files: () => ({
          data: [{ report_type: "daily_logbook", period_end: "2026-12-20", updated_at: "2026-12-20" }],
          error: null,
        }),
      },
    });

    const snap = await fetchOperationalCoverage({
      branchId: "khobar",
      asOfDate: "2026-12-26",
      supabaseClient: client,
    });

    expect(snap.sources.find((row) => row.id === "foodics_sales").state).toBe("fresh");
    expect(snap.sources.find((row) => row.id === "cash_up").state).toBe("unreconciled");
    expect(snap.sources.find((row) => row.id === "daily_logbooks").rowCount).toBe(1);
    expect(snap.sources.find((row) => row.id === "sevenrooms").state).toBe("unavailable");
    expect(snap.wastage.state).toBe("stale");
    expect(summarizeCoverage(snap.sources).unavailable).toBeGreaterThan(0);
  });

  test("failed queries stay Unavailable and do not invent coverage counts", async () => {
    const client = createMockSupabase({
      handlers: {
        commerce_orders: () => ({ data: null, error: { message: "permission denied" } }),
        commerce_dataset_freshness: () => ({ data: null, error: { message: "permission denied" } }),
      },
    });
    const snap = await fetchOperationalCoverage({ branchId: "khobar", supabaseClient: client });
    const sales = snap.sources.find((row) => row.id === "foodics_sales");
    expect(sales.state).toBe("unavailable");
    expect(sales.coverage).toBe("Unavailable");
  });
});

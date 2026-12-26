import { assessExportCoverage } from "./coverage";
import { cashUpBusinessDate, fetchCanonicalCashUpForExport, fetchCashUpCoverage } from "./cashUpSource";

describe("canonical Cash Up source", () => {
  test("resolves business date from period_end or period_start", () => {
    expect(cashUpBusinessDate({ period_end: "2026-08-12T00:00:00.000Z" })).toBe("2026-08-12");
    expect(cashUpBusinessDate({ period_start: "2026-08-13" })).toBe("2026-08-13");
  });

  test("uses Ask NAC Vault RPC daily breakdown for coverage dates", async () => {
    const supabase = {
      rpc: async () => ({
        data: {
          dayCount: 2,
          dailyBreakdown: [
            { date: "2026-08-01", totalSales: 100 },
            { date: "2026-08-02", totalSales: 200 },
          ],
        },
        error: null,
      }),
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          lte: () => q,
          gte: () => q,
          is: () => q,
          order: () => q,
          range: async () => ({ data: [], error: null }),
        };
        return q;
      },
    };
    const result = await fetchCanonicalCashUpForExport(supabase, {
      branch: "khobar",
      from: "2026-08-01",
      to: "2026-08-02",
    });
    expect(result.cashUpDates).toEqual(["2026-08-01", "2026-08-02"]);
    expect(result.facts.some((f) => f.metric_key === "total_sales" && f.period_end === "2026-08-01")).toBe(true);
    expect(result.error).toBeNull();
  });

  test("coverage path uses Vault RPC dates without requiring getSession", async () => {
    const supabase = {
      rpc: async () => ({
        data: {
          dailyBreakdown: [{ date: "2026-08-01", totalSales: 10 }],
        },
        error: null,
      }),
    };
    const coverage = await fetchCashUpCoverage(supabase, {
      branch: "khobar",
      from: "2026-08-01",
      to: "2026-08-01",
    });
    expect(coverage.cashUpDates).toEqual(["2026-08-01"]);
  });

  test("missing get_vault_cash_up_range_aggregate RPC falls back cleanly without crashing or fabricating zero totals", async () => {
    const supabase = {
      rpc: async () => ({
        data: null,
        error: {
          code: "PGRST202",
          message: "Could not find the function public.get_vault_cash_up_range_aggregate(p_branch_id, p_end_date, p_include_daily_breakdown, p_start_date) in the schema cache",
        },
      }),
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          lte: () => q,
          gte: () => q,
          is: () => q,
          order: () => q,
          range: async () => ({ data: [], error: null }),
        };
        return q;
      },
    };
    const coverage = await fetchCashUpCoverage(supabase, {
      branch: "khobar",
      from: "2026-12-20",
      to: "2026-12-26",
    });
    expect(coverage.error).toBeNull();
    expect(coverage.rpcUnavailable).toBe(true);
    expect(coverage.rpcAgg).toBeNull();
    expect(coverage.notice).toMatch(/staging schema/i);

    const readiness = assessExportCoverage({
      from: "2026-12-20",
      to: "2026-12-26",
      cashUpDates: coverage.cashUpDates,
      cashUpUnavailable: coverage.rpcUnavailable,
      cashUpNotice: coverage.notice,
    });
    expect(readiness.cashUp.status).toBe("unavailable");
    expect(readiness.cashUp.unavailable).toBe(true);
    expect(readiness.cashUp.complete).toBe(false);

    const exported = await fetchCanonicalCashUpForExport(supabase, {
      branch: "khobar",
      from: "2026-12-20",
      to: "2026-12-26",
    });
    expect(exported.error).toBeNull();
    expect(exported.rpcUnavailable).toBe(true);
    expect(exported.rpcAgg).toBeNull();
  });
});

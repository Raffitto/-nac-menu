import { fetchReviewTrackingCoverage, reviewDatesFromCoverageRpc } from "./reviewCoverage";

describe("review coverage RPC", () => {
  test("maps distinct dates only", () => {
    expect(reviewDatesFromCoverageRpc({
      dates: ["2026-08-01", "2026-08-31T00:00:00", "2026-08-01"],
    })).toEqual(["2026-08-01", "2026-08-31"]);
  });

  test("fetchReviewTrackingCoverage uses the coverage RPC, not staff rows", async () => {
    const supabase = {
      rpc: async (name, args) => {
        expect(name).toBe("get_google_review_tracking_coverage");
        expect(args).toEqual({
          p_branch_id: "khobar",
          p_start_date: "2026-08-01",
          p_end_date: "2026-08-31",
        });
        return {
          data: {
            coverage_start: "2026-08-01",
            coverage_end: "2026-08-31",
            distinct_date_count: 2,
            dates: ["2026-08-01", "2026-08-31"],
          },
          error: null,
        };
      },
    };
    const result = await fetchReviewTrackingCoverage(supabase, {
      branch: "khobar",
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(result.error).toBeNull();
    expect(result.reviewDates).toEqual(["2026-08-01", "2026-08-31"]);
  });

  test("handles missing get_google_review_tracking_coverage RPC (PGRST202 / 404) cleanly as unavailable", async () => {
    const supabase = {
      rpc: async () => ({
        data: null,
        error: {
          code: "PGRST202",
          status: 404,
          message: "Could not find the function public.get_google_review_tracking_coverage(p_branch_id, p_end_date, p_start_date) in the schema cache",
        },
      }),
    };
    const result = await fetchReviewTrackingCoverage(supabase, {
      branch: "khobar",
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(result.error).toBeNull();
    expect(result.rpc).toBeNull();
    expect(result.reviewDates).toEqual([]);
    expect(result.rpcUnavailable).toBe(true);
    expect(result.notice).toMatch(/Google review tracking coverage is not enabled/i);
  });

  test("handles thrown 42883 missing RPC error cleanly as unavailable", async () => {
    const supabase = {
      rpc: async () => {
        const err = new Error("function public.get_google_review_tracking_coverage does not exist");
        err.code = "42883";
        throw err;
      },
    };
    const result = await fetchReviewTrackingCoverage(supabase, {
      branch: "khobar",
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(result.error).toBeNull();
    expect(result.rpcUnavailable).toBe(true);
    expect(result.reviewDates).toEqual([]);
  });
});

import { renderHook, waitFor } from "@testing-library/react";
import useWeeklyReporting from "./useWeeklyReporting";

const mockFetch = jest.fn();

jest.mock("../services/weeklyReportingService", () => ({
  assertReportAccess: () => ({ ok: true }),
  latestCompletedWeekEnding: () => "2026-12-26",
  fetchWeeklyReportingSnapshot: (...args) => mockFetch(...args),
}));

describe("useWeeklyReporting", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  test("ignores a late snapshot after the branch or week changes", async () => {
    let resolveFirst;
    mockFetch
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({
        ok: true,
        snapshot: { branchId: "riyadh", weekEnding: "2026-12-19", commercial: { week: {} } },
      });

    const { result, rerender } = renderHook(
      ({ branchId, weekEnding }) => useWeeklyReporting({
        branchId,
        weekEnding,
        profile: { authenticated: true },
        enabled: true,
      }),
      { initialProps: { branchId: "khobar", weekEnding: "2026-12-26" } },
    );

    rerender({ branchId: "riyadh", weekEnding: "2026-12-19" });
    await waitFor(() => expect(result.current.snapshot?.branchId).toBe("riyadh"));

    resolveFirst({
      ok: true,
      snapshot: { branchId: "khobar", weekEnding: "2026-12-26", commercial: { week: {} } },
    });

    await waitFor(() => expect(result.current.snapshot.branchId).toBe("riyadh"));
    expect(result.current.snapshot.weekEnding).toBe("2026-12-19");
  });
});

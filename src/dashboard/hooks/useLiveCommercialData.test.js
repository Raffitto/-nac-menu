import { renderHook, waitFor } from "@testing-library/react";
import { useLiveCommercialData } from "./useLiveCommercialData";

const mockFetch = jest.fn();

jest.mock("../services/liveCommercialDataService", () => ({
  fetchLiveCommercialSnapshot: (...args) => mockFetch(...args),
}));

jest.mock("../services/dashboardQueryCache", () => ({
  peekDashboardQueryCache: () => undefined,
  invalidateDashboardQueryCache: jest.fn(),
}));

describe("useLiveCommercialData", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  test("clears loading after an unavailable commercial snapshot settles", async () => {
    mockFetch.mockResolvedValue({
      branchId: "khobar", windowDays: 30,
      orders: { status: "unavailable", netSales: null, latestDate: null },
      errors: ["commerce_orders unavailable"],
    });

    const { result } = renderHook(() => useLiveCommercialData({ branchId: "khobar", days: 30 }));
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.snapshot.orders.netSales).toBeNull();
    expect(result.current.error).toMatch(/sources could not be loaded/);
  });

  test("clears loading when the commercial request rejects", async () => {
    mockFetch.mockRejectedValue(new Error("404"));

    const { result } = renderHook(() => useLiveCommercialData({ branchId: "khobar", days: 30 }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.snapshot).toBeNull();
    expect(result.current.error).toBe("404");
  });
});

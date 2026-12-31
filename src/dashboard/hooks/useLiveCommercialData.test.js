import { act, renderHook, waitFor } from "@testing-library/react";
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

  test("first-load commerce_orders failure shows Unavailable sales, never zero", async () => {
    mockFetch.mockResolvedValue({
      branchId: "khobar",
      windowDays: 30,
      requestedEndDate: null,
      orders: { status: "unavailable", netSales: 0, covers: 0 },
      errors: ["commerce_orders: permission denied"],
    });

    const { result } = renderHook(() => useLiveCommercialData({ branchId: "khobar", days: 30 }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.snapshot).not.toBeNull();
    expect(result.current.snapshot.orders.status).toBe("unavailable");
    expect(result.current.snapshot.orders.netSales).toBeNull();
    expect(result.current.snapshot.orders.covers).toBeNull();
    expect(result.current.snapshot.orders.orderCount).toBeNull();
    expect(result.current.error).toMatch(/Unavailable/);
  });

  test("commerce_orders failure retains previous verified values for the same branch and period", async () => {
    mockFetch
      .mockResolvedValueOnce({
        branchId: "khobar",
        windowDays: 30,
        requestedEndDate: null,
        orders: { status: "live", netSales: 111490.43, covers: 1570, orderCount: 728 },
        errors: [],
      })
      .mockResolvedValueOnce({
        branchId: "khobar",
        windowDays: 30,
        requestedEndDate: null,
        orders: { status: "unavailable", netSales: null, covers: null },
        errors: ["commerce_orders: timeout"],
      });

    const { result } = renderHook(() => useLiveCommercialData({ branchId: "khobar", days: 30 }));
    await waitFor(() => expect(result.current.snapshot?.orders?.netSales).toBe(111490.43));

    await act(async () => {
      await result.current.reload();
    });
    await waitFor(() => expect(result.current.error).toMatch(/previously verified values are retained/));
    expect(result.current.snapshot.orders.netSales).toBe(111490.43);
    expect(result.current.snapshot.orders.covers).toBe(1570);
  });
});

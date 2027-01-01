import {
  branchComparisonRows,
  channelMixFromOrders,
  paymentMixFromFacts,
  periodComparison,
  wastageDepartmentBreakdown,
  wastageKpiMeta,
  wastageShareOfSales,
} from "./executiveChartData";

describe("executiveChartData", () => {
  test("keeps missing commercial inputs unavailable instead of zero", () => {
    expect(channelMixFromOrders({ status: "unavailable", orderTypeBreakdown: [{ orderType: "dine_in", exVatNetSales: 10 }] })).toEqual([]);
    expect(paymentMixFromFacts([])).toEqual([]);
    expect(wastageShareOfSales({ wastageValue: null, netSales: 100 })).toBeNull();
    expect(wastageDepartmentBreakdown({
      source: "v3_wastage_workbook",
      wastage: { status: "unavailable" },
      john: { boh_raw_waste: [], bar_raw_waste: [] },
    })).toEqual({ boh: null, bar: null, source: "v3_wastage_workbook" });
    expect(wastageKpiMeta({ coverage: { wastage: { value: null, state: "unavailable" } }, split: { boh: 0, bar: 0 } }))
      .toBe("No connected wastage feed");
    expect(wastageKpiMeta({ coverage: { wastage: { value: null, state: "stale" } }, split: { boh: 0, bar: 0 } }))
      .toBe("Awaiting wastage sync");
    expect(wastageShareOfSales({ wastageValue: 10, netSales: null })).toBeNull();
    expect(periodComparison({ wow: { current: null, prior: null, deltaPct: null } }).current).toBeNull();
  });

  test("builds channel, payment, wastage, and branch comparison from verified rows", () => {
    expect(channelMixFromOrders({
      status: "live",
      orderTypeBreakdown: [{ orderType: "dine_in", exVatNetSales: 80 }, { orderType: "takeaway", exVatNetSales: 20 }],
    })).toEqual([
      { label: "dine_in", value: 80 },
      { label: "takeaway", value: 20 },
    ]);
    expect(paymentMixFromFacts([
      { metric_value: 40, dimensions: { method: "mada" } },
      { metric_value: 10, dimensions: { method: "cash" } },
    ])).toEqual([
      { label: "mada", value: 40 },
      { label: "cash", value: 10 },
    ]);
    expect(wastageShareOfSales({ wastageValue: 25, netSales: 100 })).toBe(25);
    expect(wastageDepartmentBreakdown({
      source: "v3_wastage_workbook",
      john: {
        boh_raw_waste: [{}, {}],
        bar_raw_waste: [{}],
      },
    })).toEqual({ boh: 2, bar: 1, source: "v3_wastage_workbook" });
    expect(branchComparisonRows({
      khobar: { orders: { status: "live", netSales: 100, covers: 20, orderCount: 4, avgTicket: 25, latestDate: "2026-12-26" } },
      jeddah: { orders: { status: "unavailable", netSales: 0, covers: 0 } },
    })).toEqual([
      { branchId: "khobar", netSales: 100, covers: 20, orderCount: 4, avgTicket: 25, latestDate: "2026-12-26", status: "live" },
      { branchId: "jeddah", netSales: null, covers: null, orderCount: null, avgTicket: null, latestDate: null, status: "unavailable" },
    ]);
  });
});

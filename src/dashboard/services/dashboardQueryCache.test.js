import {
  cachedDashboardQuery,
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "./dashboardQueryCache";

describe("dashboardQueryCache", () => {
  beforeEach(() => {
    invalidateDashboardQueryCache();
  });

  test("peeks a warm TTL entry so remounts can paint without a loading flash", async () => {
    const loader = jest.fn(async () => ({ netSales: 12 }));
    await cachedDashboardQuery(["commercial", "khobar", 30], loader);
    expect(peekDashboardQueryCache(["commercial", "khobar", 30])).toEqual({ netSales: 12 });
    expect(loader).toHaveBeenCalledTimes(1);
    await cachedDashboardQuery(["commercial", "khobar", 30], loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  test("does not invent a cached value after invalidation", async () => {
    await cachedDashboardQuery(["weekly", "khobar", "2026-12-26"], async () => ({ ok: true }));
    invalidateDashboardQueryCache("weekly|khobar");
    expect(peekDashboardQueryCache(["weekly", "khobar", "2026-12-26"])).toBeUndefined();
  });
});

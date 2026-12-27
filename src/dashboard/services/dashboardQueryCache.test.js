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

  test("shares one in-flight commercial request between prefetch and Overview", async () => {
    let resolveLoader;
    const loader = jest.fn(() => new Promise((resolve) => { resolveLoader = resolve; }));
    const first = cachedDashboardQuery(["commercial", "khobar", 30], loader);
    const second = cachedDashboardQuery(["commercial", "khobar", 30], loader);
    await Promise.resolve();
    resolveLoader({ netSales: 40 });
    await expect(first).resolves.toEqual({ netSales: 40 });
    await expect(second).resolves.toEqual({ netSales: 40 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  test("does not invent a cached value after invalidation", async () => {
    await cachedDashboardQuery(["weekly", "khobar", "2026-12-26"], async () => ({ ok: true }));
    invalidateDashboardQueryCache("weekly|khobar");
    expect(peekDashboardQueryCache(["weekly", "khobar", "2026-12-26"])).toBeUndefined();
  });
});

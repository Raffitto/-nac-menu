import {
  cachedDashboardQuery,
  cachedRpcQuery,
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "./dashboardQueryCache";

describe("dashboardQueryCache", () => {
  beforeAll(() => {
    process.env.NAC_QUERY_CACHE = "1";
  });

  afterAll(() => {
    process.env.NAC_QUERY_CACHE = "0";
  });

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

  test("shares one in-flight rollup RPC across Overview callers", async () => {
    let resolveRpc;
    const supabase = {
      rpc: jest.fn(() => new Promise((resolve) => { resolveRpc = resolve; })),
    };
    const params = { p_branch: "khobar", p_hours: 24 };
    const first = cachedRpcQuery(supabase, "get_bi_dashboard_from_rollup", params);
    const second = cachedRpcQuery(supabase, "get_bi_dashboard_from_rollup", params);
    await Promise.resolve();
    resolveRpc({ data: { total_sessions: 4 }, error: null });
    await expect(first).resolves.toEqual({ data: { total_sessions: 4 }, error: null });
    await expect(second).resolves.toEqual({ data: { total_sessions: 4 }, error: null });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  test("does not invent a cached value after invalidation", async () => {
    await cachedDashboardQuery(["weekly", "khobar", "2026-12-26"], async () => ({ ok: true }));
    invalidateDashboardQueryCache("weekly|khobar");
    expect(peekDashboardQueryCache(["weekly", "khobar", "2026-12-26"])).toBeUndefined();
  });
});

test("invalidated in-flight response cannot overwrite a newer refresh", async () => {
  process.env.NAC_QUERY_CACHE = "1";
  invalidateDashboardQueryCache();
  const key = ["commercial", "khobar", 7];
  let finishOld;
  const old = cachedDashboardQuery(key, () => new Promise((resolve) => { finishOld = resolve; }));
  await Promise.resolve();
  invalidateDashboardQueryCache("commercial|khobar");
  await cachedDashboardQuery(key, async () => ({ netSales: 200 }));
  finishOld({ netSales: 100 });
  await old;
  expect(peekDashboardQueryCache(key)).toEqual({ netSales: 200 });
  process.env.NAC_QUERY_CACHE = "0";
});

test("failed RPC responses are not cached", async () => {
  process.env.NAC_QUERY_CACHE = "1";
  invalidateDashboardQueryCache();
  const client = { rpc: jest.fn().mockResolvedValueOnce({ error: { message: "timeout" } }).mockResolvedValueOnce({ data: 42 }) };
  await cachedRpcQuery(client, "example", {});
  await expect(cachedRpcQuery(client, "example", {})).resolves.toEqual({ data: 42 });
  expect(client.rpc).toHaveBeenCalledTimes(2);
  process.env.NAC_QUERY_CACHE = "0";
});

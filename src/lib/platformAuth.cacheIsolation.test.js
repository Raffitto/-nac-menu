jest.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
      getUser: jest.fn(),
      signOut: jest.fn().mockResolvedValue({ error: null }),
    },
    from: jest.fn(),
  },
}));
jest.mock("./menuApi", () => ({ fetchMenuCatalogueForBranch: jest.fn() }));

import { supabase } from "./supabase";
import { AUTH_STORAGE_KEY, readInitialPlatformSession, subscribePlatformSession, signOutPlatform, syncPlatformCacheSession } from "./platformAuth";
import {
  cachedDashboardQuery,
  cachedRpcQuery,
  peekDashboardQueryCache,
  rpcCacheKey,
} from "../dashboard/services/dashboardQueryCache";
import {
  cachedBranchLoad,
  inventoryQueryCache,
  sessionAnalyticsQueryCache,
} from "./branchQueryCache";
import {
  getCachedIntelligence,
  peekCachedIntelligence,
  setCachedIntelligence,
} from "../dashboard/utils/intelligenceCache";
import { fetchFoodBibleOverview, fetchInventoryStaffAccess } from "./inventoryApi";
import { fetchMenuCatalogueForBranch } from "./menuApi";

const session = (id) => ({ access_token: "synthetic-token", user: { id, email: id + "@example.test" } });
const owner = session("owner");
const manager = session("manager");
const dashboardKey = ["weekly", "khobar", "2026-12-26"];
const rpcParams = { p_branch: "khobar", p_hours: 24 };
const rpcKey = rpcCacheKey("example", rpcParams);
const intelKey = "menu-bi:khobar";
const resolveDeferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe("authenticated account cache boundary", () => {
  let onAuth;
  let unsubscribe;
  let priorEnv;
  beforeEach(() => {
    priorEnv = process.env.NAC_QUERY_CACHE;
    process.env.NAC_QUERY_CACHE = "1";
    jest.clearAllMocks();
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    syncPlatformCacheSession(null, { force: true });
    supabase.auth.onAuthStateChange.mockImplementation((cb) => {
      onAuth = cb;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    });
    supabase.from.mockImplementation((table) => ({
      select: () => ({
        ilike: (_column, email) => table === "ask_nac_staff"
          ? { maybeSingle: async () => ({ data: { vault_role: email.startsWith("owner") ? "developer" : "manager", primary_branch_id: "khobar" }, error: null }) }
          : Promise.resolve({ data: [{ branch_id: "khobar" }], error: null }),
      }),
    }));
  });
  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
    syncPlatformCacheSession(null, { force: true });
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    if (priorEnv === undefined) delete process.env.NAC_QUERY_CACHE;
    else process.env.NAC_QUERY_CACHE = priorEnv;
  });

  test("same-branch account change clears warm results atomically and rejects old in-flight cache writes", async () => {
    const bootstrap = resolveDeferred();
    supabase.auth.getSession.mockReturnValue(bootstrap.promise);
    const onChange = jest.fn(({ session: next }) => {
      if (next?.user.id === "manager") {
        expect(peekDashboardQueryCache(dashboardKey)).toBeUndefined();
        expect(peekDashboardQueryCache(rpcKey)).toBeUndefined();
        expect(inventoryQueryCache.peek("khobar", "ingredients")).toBeNull();
        expect(sessionAnalyticsQueryCache.peek("khobar", "summary")).toBeNull();
        expect(peekCachedIntelligence(intelKey)).toBeNull();
      }
    });
    unsubscribe = subscribePlatformSession(onChange);
    onAuth("SIGNED_IN", owner);
    await cachedDashboardQuery(dashboardKey, async () => ({ sales: 99 }));
    await cachedRpcQuery({ rpc: jest.fn().mockResolvedValue({ data: "owner only" }) }, "example", rpcParams);
    inventoryQueryCache.put("khobar", "ingredients", ["owner"]);
    sessionAnalyticsQueryCache.put("khobar", "summary", { owner: true });
    setCachedIntelligence(intelKey, "owner");

    const oldDashboard = resolveDeferred();
    const oldBranch = resolveDeferred();
    const oldIntel = resolveDeferred();
    const previous = [
      cachedDashboardQuery(dashboardKey, () => oldDashboard.promise, { bypass: true }),
      cachedBranchLoad(inventoryQueryCache, "khobar", "late", () => oldBranch.promise),
      getCachedIntelligence("late-intel", () => oldIntel.promise),
    ];
    await settle();
    onAuth("SIGNED_IN", manager);
    // Bootstrap was started before the authenticated switch; it must not restore owner.
    bootstrap.resolve({ data: { session: owner }, error: null });
    await settle();
    expect(onChange.mock.calls.at(-1)[0].session.user.id).toBe("manager");

    const managerLoader = jest.fn().mockResolvedValue({ sales: 2 });
    await cachedDashboardQuery(dashboardKey, managerLoader);
    expect(managerLoader).toHaveBeenCalledTimes(1);
    await cachedBranchLoad(inventoryQueryCache, "khobar", "late", async () => ["manager"]);
    await getCachedIntelligence("late-intel", async () => "manager");
    oldDashboard.resolve({ sales: 99 });
    oldBranch.resolve(["owner"]);
    oldIntel.resolve("owner");
    await Promise.all(previous);
    expect(peekDashboardQueryCache(dashboardKey)).toEqual({ sales: 2 });
    expect(inventoryQueryCache.peek("khobar", "late").data).toEqual(["manager"]);
    expect(peekCachedIntelligence("late-intel")).toBe("manager");
  });

  test("successful getSession with explicit null rejects old persisted identity across remounts", async () => {
    const stale = { ...owner, access_token: "stale-explicit-null-fixture" };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(stale));
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const seen = jest.fn();
    unsubscribe = subscribePlatformSession(seen);
    expect(seen.mock.calls[0][0].session).toEqual(stale);
    await cachedDashboardQuery(dashboardKey, async () => ({ sales: 99 }));
    await settle();
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    expect(readInitialPlatformSession()).toBeNull();
    expect(peekDashboardQueryCache(dashboardKey)).toBeUndefined();
    onAuth("INITIAL_SESSION", null);
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    expect(readInitialPlatformSession()).toBeNull();
  });

  test("INITIAL_SESSION null suppresses stale identity and pending verified null never restores it", async () => {
    const stale = { ...owner, access_token: "stale-initial-null-fixture" };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(stale));
    const bootstrap = resolveDeferred();
    supabase.auth.getSession.mockReturnValue(bootstrap.promise);
    const seen = jest.fn();
    unsubscribe = subscribePlatformSession(seen);
    expect(seen.mock.calls[0][0].session).toEqual(stale);
    onAuth("INITIAL_SESSION", null);
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    expect(readInitialPlatformSession()).toBeNull();
    bootstrap.resolve({ data: { session: null }, error: null });
    await settle();
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    expect(readInitialPlatformSession()).toBeNull();
  });

  test("ambiguous INITIAL_SESSION null permits fallback only after a real getSession error", async () => {
    const stale = { ...owner, access_token: "stale-network-error-fixture" };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(stale));
    const bootstrap = resolveDeferred();
    supabase.auth.getSession.mockReturnValue(bootstrap.promise);
    const seen = jest.fn();
    unsubscribe = subscribePlatformSession(seen);
    onAuth("INITIAL_SESSION", null);
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    bootstrap.resolve({ data: { session: null }, error: { message: "Failed to fetch" } });
    await settle();
    expect(seen.mock.calls.at(-1)[0]).toMatchObject({ session: stale, issue: "verification_degraded" });
    onAuth("INITIAL_SESSION", null);
    expect(seen.mock.calls.at(-1)[0]).toMatchObject({ session: stale, issue: "verification_degraded" });
  });

  test("SDK missing-session error is not treated as a recoverable network outage", async () => {
    const stale = { ...owner, access_token: "revoked-session-fixture" };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(stale));
    supabase.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" },
    });
    const seen = jest.fn();
    unsubscribe = subscribePlatformSession(seen);
    await settle();
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    expect(readInitialPlatformSession()).toBeNull();
  });

  test("same-account token refresh preserves cache, sign-out clears synchronously", async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: owner }, error: null });
    const seen = jest.fn();
    unsubscribe = subscribePlatformSession(seen);
    onAuth("SIGNED_IN", owner);
    await cachedDashboardQuery(dashboardKey, async () => ({ sales: 1 }));
    onAuth("TOKEN_REFRESHED", { ...owner, access_token: "different-synthetic-token" });
    expect(peekDashboardQueryCache(dashboardKey)).toEqual({ sales: 1 });
    onAuth("SIGNED_OUT", null);
    expect(peekDashboardQueryCache(dashboardKey)).toBeUndefined();
    expect(seen.mock.calls.at(-1)[0].session).toBeNull();
    syncPlatformCacheSession(owner);
    await cachedDashboardQuery(dashboardKey, async () => ({ sales: 1 }));
    await signOutPlatform();
    expect(peekDashboardQueryCache(dashboardKey)).toBeUndefined();
  });

  test("Food Bible branch cache is account-bound and ignores late prior-account reads", async () => {
    const catalogue = (name) => ({
      data: {
        categories: [{ id: "cat", name_en: "Mains" }],
        sections: [{ id: "sec", category_id: "cat", name_en: "Plates" }],
        items: [{ id: name, section_id: "sec", name_en: name, active: true }],
      },
      error: null,
    });
    const chain = {
      or: () => chain,
      order: async () => ({ data: [], error: null }),
    };
    supabase.from.mockImplementation(() => ({ select: () => chain }));
    syncPlatformCacheSession(owner);
    fetchMenuCatalogueForBranch.mockResolvedValue(catalogue("owner fixture"));
    const ownerResult = await fetchFoodBibleOverview({ branchId: "khobar" });
    expect(ownerResult.rows.some((r) => r.displayName === "owner fixture")).toBe(true);
    expect((await fetchFoodBibleOverview({ branchId: "khobar" })).meta.cacheHit).toBe(true);

    const late = resolveDeferred();
    fetchMenuCatalogueForBranch.mockReturnValueOnce(late.promise);
    const oldRead = fetchFoodBibleOverview({ branchId: "khobar", forceRefresh: true });
    syncPlatformCacheSession(manager);
    fetchMenuCatalogueForBranch.mockResolvedValue(catalogue("manager fixture"));
    const newRead = await fetchFoodBibleOverview({ branchId: "khobar" });
    expect(newRead.meta.cacheHit).toBe(false);
    expect(newRead.rows.some((r) => r.displayName === "manager fixture")).toBe(true);
    late.resolve(catalogue("owner fixture"));
    await oldRead;
    const warm = await fetchFoodBibleOverview({ branchId: "khobar" });
    expect(warm.meta.cacheHit).toBe(true);
    expect(warm.rows.some((r) => r.displayName === "owner fixture")).toBe(false);
    expect(warm.rows.some((r) => r.displayName === "manager fixture")).toBe(true);
  });

  test("inventory cached staff authorization follows account and old pending lookup cannot replace it", async () => {
    syncPlatformCacheSession(owner);
    supabase.auth.getUser.mockResolvedValue({ data: { user: owner.user }, error: null });
    await expect(fetchInventoryStaffAccess()).resolves.toMatchObject({ email: owner.user.email, vaultRole: "developer" });
    syncPlatformCacheSession(manager);
    supabase.auth.getUser.mockResolvedValue({ data: { user: manager.user }, error: null });
    await expect(fetchInventoryStaffAccess()).resolves.toMatchObject({ email: manager.user.email, vaultRole: "manager" });

    syncPlatformCacheSession(owner);
    const oldLookup = resolveDeferred();
    supabase.auth.getUser.mockReturnValueOnce(oldLookup.promise);
    const late = fetchInventoryStaffAccess();
    syncPlatformCacheSession(manager);
    supabase.auth.getUser.mockResolvedValue({ data: { user: manager.user }, error: null });
    const fresh = await fetchInventoryStaffAccess();
    oldLookup.resolve({ data: { user: owner.user }, error: null });
    await late;
    expect(await fetchInventoryStaffAccess()).toEqual(fresh);
    expect(fresh.vaultRole).toBe("manager");
  });
});

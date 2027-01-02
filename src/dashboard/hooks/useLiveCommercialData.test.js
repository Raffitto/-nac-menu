import { act, renderHook, waitFor } from "@testing-library/react";
import { useLiveCommercialData } from "./useLiveCommercialData";
import { cachedDashboardQuery, invalidateDashboardQueryCache } from "../services/dashboardQueryCache";
import { commercialCacheKey, dashboardAccountScope } from "../services/dashboardAccountScope";

const makeRbac=(id)=>({session:{user:{id,email:id+"@example.invalid"}},profile:{authenticated:true,email:id+"@example.invalid",allBranches:true,permissions:[]}});
let mockRbac=makeRbac("a");
jest.mock("../context/RbacContext",()=>({useRbacOptional:()=>mockRbac}));

const mockFetch = jest.fn();

jest.mock("../services/liveCommercialDataService", () => ({
  fetchLiveCommercialSnapshot: (...args) => mockFetch(...args),
}));

beforeEach(()=>{
  mockRbac=makeRbac("a");
  process.env.NAC_QUERY_CACHE="1";
  invalidateDashboardQueryCache();
});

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
      googleSnapshots: {rating:4.5, reviewCount:4636},
      errors: ["commerce_orders: permission denied"],
    });

    const { result } = renderHook(() => useLiveCommercialData({ branchId: "khobar", days: 30 }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.snapshot).not.toBeNull();
    expect(result.current.snapshot.orders.status).toBe("unavailable");
    expect(result.current.snapshot.orders.netSales).toBeNull();
    expect(result.current.snapshot.orders.covers).toBeNull();
    expect(result.current.snapshot.orders.orderCount).toBeNull();
    expect(result.current.snapshot.googleSnapshots.rating).toBe(4.5);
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


test("scoped early revenue is visible while pending, but is hidden immediately when disabled",async()=>{
  let emit, finish;
  mockFetch.mockImplementation(({onPartialSnapshot})=>{emit=onPartialSnapshot;return new Promise(resolve=>{finish=resolve})});
  const {result,rerender}=renderHook(({enabled})=>useLiveCommercialData({branchId:"khobar",days:1,endDate:"2027-01-01",progressive:true,enabled}),{initialProps:{enabled:true}});
  await waitFor(()=>expect(emit).toBeDefined());
  await act(async()=>emit({branchId:"khobar",windowDays:1,requestedEndDate:"2027-01-01",pendingSources:true,orders:{status:"live",netSales:100}}));
  expect(result.current.snapshot.orders.netSales).toBe(100);
  expect(result.current.snapshot.pendingSources).toBe(true);
  rerender({enabled:false});
  expect(result.current.snapshot).toBeNull();
  await act(async()=>finish({branchId:"khobar",windowDays:1,requestedEndDate:"2027-01-01",orders:{status:"live",netSales:100}}));
  expect(result.current.snapshot).toBeNull();
});

function liveSnap(netSales, branchId="khobar"){
  return {branchId,windowDays:30,requestedEndDate:null,orders:{status:"live",netSales},errors:[]};
}

test("same-date same-branch A→B hides cached and late A data, then logout hides B",async()=>{
  const a=mockRbac;
  const aScope=dashboardAccountScope(a.profile,a.session);
  await cachedDashboardQuery(commercialCacheKey("khobar",30,null,aScope),async()=>liveSnap(999));
  let emitA,finishA,finishB;
  mockFetch.mockReset().mockImplementationOnce(({onPartialSnapshot})=>{
    emitA=onPartialSnapshot;return new Promise(resolve=>{finishA=resolve;});
  }).mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve;}));
  const {result,rerender}=renderHook(()=>useLiveCommercialData({branchId:"khobar",days:30,progressive:true}));
  await waitFor(()=>expect(finishA).toBeDefined());
  expect(result.current.snapshot.orders.netSales).toBe(999);
  mockRbac=makeRbac("b");
  rerender();
  expect(result.current.snapshot).toBeNull();
  await waitFor(()=>expect(finishB).toBeDefined());
  await act(async()=>{emitA({...liveSnap(888),pendingSources:true});finishA(liveSnap(777));});
  expect(result.current.snapshot).toBeNull();
  await act(async()=>finishB(liveSnap(222)));
  expect(result.current.snapshot.orders.netSales).toBe(222);
  mockRbac={session:null,profile:{authenticated:false}};
  rerender();
  expect(result.current.snapshot).toBeNull();
  expect(result.current.loading).toBe(false);
});

test("true all-branch scope never paints a prior Khobar value; unavailable remains unavailable",async()=>{
  mockFetch.mockReset().mockResolvedValueOnce(liveSnap(100))
    .mockResolvedValueOnce({branchId:"all",windowDays:30,requestedEndDate:null,orders:{status:"unavailable",netSales:null},errors:["Select a specific permitted branch"]});
  const {result,rerender}=renderHook(({branchId})=>useLiveCommercialData({branchId,days:30}),{initialProps:{branchId:"khobar"}});
  await waitFor(()=>expect(result.current.snapshot.orders.netSales).toBe(100));
  rerender({branchId:"all"});
  expect(result.current.snapshot).toBeNull();
  await waitFor(()=>expect(result.current.snapshot?.branchId).toBe("all"));
  expect(result.current.snapshot.orders.netSales).toBeNull();
});

test("fails closed on session verification error even with a previous same-scope result",async()=>{
  mockFetch.mockReset().mockResolvedValueOnce(liveSnap(100))
    .mockRejectedValueOnce(Object.assign(new Error("Management account changed"),{code:"dashboard_account_scope"}));
  const {result}=renderHook(()=>useLiveCommercialData({branchId:"khobar",days:30}));
  await waitFor(()=>expect(result.current.snapshot?.orders?.netSales).toBe(100));
  await act(async()=>result.current.reload());
  expect(result.current.snapshot).toBeNull();
  expect(result.current.error).toMatch(/account changed/);
});

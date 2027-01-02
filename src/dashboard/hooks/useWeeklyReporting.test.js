import { act, renderHook, waitFor } from "@testing-library/react";
import useWeeklyReporting from "./useWeeklyReporting";
import { cachedDashboardQuery,invalidateDashboardQueryCache } from "../services/dashboardQueryCache";
import { dashboardAccountScope,weeklyCacheKey } from "../services/dashboardAccountScope";
const makeRbac=(id)=>({session:{user:{id,email:id+"@example.invalid"}},profile:{authenticated:true,email:id+"@example.invalid",allBranches:true,permissions:[]}});
let mockRbac=makeRbac("a");
jest.mock("../context/RbacContext",()=>({useRbacOptional:()=>mockRbac}));
beforeEach(()=>{mockRbac=makeRbac("a");process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();});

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

    await waitFor(()=>expect(resolveFirst).toBeDefined());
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


test("does not expose late revenue-only snapshots after scope changes", async()=>{
  let emitFirst,finishFirst;
  mockFetch
    .mockImplementationOnce(({onPartialSnapshot})=>{emitFirst=onPartialSnapshot;return new Promise(resolve=>{finishFirst=resolve})})
    .mockResolvedValueOnce({ok:true,snapshot:{branchId:"jeddah",weekEnding:"2026-12-12",commercial:{week:{}}}});
  const {result,rerender}=renderHook(({branchId,weekEnding})=>useWeeklyReporting({branchId,weekEnding,profile:{authenticated:true},progressive:true}),{initialProps:{branchId:"khobar",weekEnding:"2026-12-12"}});
  await waitFor(()=>expect(emitFirst).toBeDefined());
  await act(async()=>emitFirst({branchId:"khobar",weekEnding:"2026-12-12",pendingSources:true,commercial:{week:{netSalesMinor:100}}}));
  expect(result.current.snapshot.pendingSources).toBe(true);
  rerender({branchId:"jeddah",weekEnding:"2026-12-12"});
  expect(result.current.snapshot?.branchId).not.toBe("khobar");
  await waitFor(()=>expect(result.current.snapshot.branchId).toBe("jeddah"));
  await act(async()=>{emitFirst({branchId:"khobar",weekEnding:"2026-12-12",pendingSources:true});finishFirst({ok:true,snapshot:{branchId:"khobar",weekEnding:"2026-12-12"}})});
  expect(result.current.snapshot.branchId).toBe("jeddah");
});

function weekSnap(amount,branchId="khobar",weekEnding="2026-12-26"){
  return {branchId,weekEnding,commercial:{week:{netSalesMinor:amount,coverage:{complete:true}}}};
}

test("same branch/date account change rejects prior warm cache and late partial/final results",async()=>{
  const aScope=dashboardAccountScope(mockRbac.profile,mockRbac.session);
  await cachedDashboardQuery(weeklyCacheKey("khobar","2026-12-26",aScope),async()=>({ok:true,snapshot:weekSnap(999)}));
  const {result,rerender}=renderHook(()=>useWeeklyReporting({branchId:"khobar",weekEnding:"2026-12-26",profile:mockRbac.profile,progressive:true}));
  expect(result.current.snapshot.commercial.week.netSalesMinor).toBe(999);
  await waitFor(()=>expect(result.current.loading).toBe(false));
  let emitA,finishA,finishB;
  mockFetch.mockReset().mockImplementationOnce(({onPartialSnapshot})=>{
    emitA=onPartialSnapshot;return new Promise(resolve=>{finishA=resolve;});
  }).mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve;}));
  act(()=>{result.current.reload();});
  await waitFor(()=>expect(finishA).toBeDefined());
  mockRbac=makeRbac("b");
  rerender();
  expect(result.current.snapshot).toBeNull();
  await waitFor(()=>expect(finishB).toBeDefined());
  await act(async()=>{emitA({...weekSnap(888),pendingSources:true});finishA({ok:true,snapshot:weekSnap(777)});});
  expect(result.current.snapshot).toBeNull();
  await act(async()=>finishB({ok:true,snapshot:weekSnap(222)}));
  expect(result.current.snapshot.commercial.week.netSalesMinor).toBe(222);
  mockRbac={session:null,profile:{authenticated:false}};
  rerender();
  expect(result.current.snapshot).toBeNull();
  expect(result.current.loading).toBe(false);
});

test("same-account rerender uses one load, and failed B never retains A's completed week",async()=>{
  mockFetch.mockReset().mockResolvedValueOnce({ok:true,snapshot:weekSnap(111)})
    .mockResolvedValueOnce({ok:true,sourceErrors:["commerce_orders"],snapshot:{...weekSnap(null),commercial:{week:{netSalesMinor:null,coverage:{complete:false}}}}});
  const {result,rerender}=renderHook(()=>useWeeklyReporting({branchId:"khobar",weekEnding:"2026-12-26",profile:mockRbac.profile}));
  await waitFor(()=>expect(result.current.snapshot?.commercial?.week?.netSalesMinor).toBe(111));
  rerender();expect(mockFetch).toHaveBeenCalledTimes(1);
  mockRbac=makeRbac("b");rerender();
  expect(result.current.snapshot).toBeNull();
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.snapshot.commercial.week.netSalesMinor).toBeNull();
  expect(result.current.error).toMatch(/could not be refreshed/);
});

test("weekly session verification error clears previously verified data rather than retaining it",async()=>{
  mockFetch.mockReset().mockResolvedValueOnce({ok:true,snapshot:weekSnap(100)})
    .mockRejectedValueOnce(Object.assign(new Error("Management account changed"),{code:"dashboard_account_scope"}));
  const {result}=renderHook(()=>useWeeklyReporting({branchId:"khobar",weekEnding:"2026-12-26",profile:mockRbac.profile}));
  await waitFor(()=>expect(result.current.snapshot?.commercial?.week?.netSalesMinor).toBe(100));
  await act(async()=>result.current.reload());
  expect(result.current.snapshot).toBeNull();
  expect(result.current.error).toMatch(/account changed/);
});

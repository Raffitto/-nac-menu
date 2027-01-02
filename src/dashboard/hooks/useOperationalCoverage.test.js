import { act, renderHook, waitFor } from "@testing-library/react";
import { useOperationalCoverage } from "./useOperationalCoverage";
import { cachedDashboardQuery,invalidateDashboardQueryCache } from "../services/dashboardQueryCache";
import { coverageCacheKey,dashboardAccountScope } from "../services/dashboardAccountScope";

const makeRbac=id=>({session:{user:{id,email:id+"@example.invalid"}},profile:{authenticated:true,email:id+"@example.invalid",allBranches:true,permissions:[]}});
let mockRbac=makeRbac("a");
const mockFetch=jest.fn();
jest.mock("../context/RbacContext",()=>({useRbacOptional:()=>mockRbac}));
jest.mock("../services/operationalCoverageService",()=>({fetchOperationalCoverage:(...args)=>mockFetch(...args)}));
const snap=(branchId,value)=>({branchId,wastage:{value},summary:{total:1}});
beforeEach(()=>{mockRbac=makeRbac("a");mockFetch.mockReset();process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();});

test("never paints previous branch coverage while the new branch is loading",async()=>{
  let finishB;
  mockFetch.mockResolvedValueOnce(snap("khobar",999)).mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve;}));
  const {result,rerender}=renderHook(({branchId})=>useOperationalCoverage({branchId}),{initialProps:{branchId:"khobar"}});
  await waitFor(()=>expect(result.current.coverage?.wastage.value).toBe(999));
  rerender({branchId:"hettin"});
  expect(result.current.coverage).toBeNull();
  await waitFor(()=>expect(finishB).toEqual(expect.any(Function)));
  await act(async()=>finishB(snap("hettin",100)));
  expect(result.current.coverage.wastage.value).toBe(100);
});

test("same-branch account switch and disable never show old cached or delayed coverage",async()=>{
  await cachedDashboardQuery(["coverage","khobar",""],async()=>snap("khobar",999));
  let finishA,finishB;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{finishA=resolve;}))
    .mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve;}));
  const {result,rerender}=renderHook(({enabled})=>useOperationalCoverage({branchId:"khobar",enabled}),{initialProps:{enabled:true}});
  expect(result.current.coverage).toBeNull();
  await waitFor(()=>expect(finishA).toEqual(expect.any(Function)));
  mockRbac=makeRbac("b");rerender({enabled:true});
  await waitFor(()=>expect(finishB).toEqual(expect.any(Function)));
  await act(async()=>finishA(snap("khobar",888)));
  expect(result.current.coverage).toBeNull();
  await act(async()=>finishB(snap("khobar",222)));
  expect(result.current.coverage.wastage.value).toBe(222);
  rerender({enabled:false});
  expect(result.current.coverage).toBeNull();
});

test("logout hides previously loaded coverage without requesting new source data",async()=>{
  mockFetch.mockResolvedValueOnce(snap("khobar",222));
  const {result,rerender}=renderHook(()=>useOperationalCoverage({branchId:"khobar"}));
  await waitFor(()=>expect(result.current.coverage?.wastage.value).toBe(222));
  mockRbac={session:null,profile:{authenticated:false}};rerender();
  expect(result.current.coverage).toBeNull();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("same-account warm cache remains usable but account verification failure clears it",async()=>{
  const scope=dashboardAccountScope(mockRbac.profile,mockRbac.session);
  await cachedDashboardQuery(coverageCacheKey("khobar","",scope),async()=>snap("khobar",100));
  let finish;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockRejectedValueOnce(Object.assign(new Error("Coverage account changed"),{code:"dashboard_account_scope"}));
  const {result}=renderHook(()=>useOperationalCoverage({branchId:"khobar"}));
  expect(result.current.coverage.wastage.value).toBe(100);
  await waitFor(()=>expect(finish).toEqual(expect.any(Function)));
  await act(async()=>finish(snap("khobar",110)));
  expect(result.current.coverage.wastage.value).toBe(110);
  await act(async()=>result.current.reload());
  expect(result.current.coverage).toBeNull();
});

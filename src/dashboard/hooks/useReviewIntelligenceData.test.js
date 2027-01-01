import { act, renderHook } from "@testing-library/react";
import { useReviewIntelligenceData } from "./useReviewIntelligenceData";
import { fetchUnifiedReviewTruth } from "../../lib/unifiedReviewTruth";

jest.mock("../../lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: () => true }));
jest.mock("../../lib/unifiedReviewTruth", () => ({
  ...jest.requireActual("../../lib/unifiedReviewTruth"),
  fetchUnifiedReviewTruth: jest.fn(),
}));
jest.mock("../context/PlatformFiltersContext", () => ({ usePlatformFiltersOptional: () => null }));
let mockRbac;
jest.mock("../context/RbacContext", () => ({ useRbacOptional: () => mockRbac }));

const profile = (email) => ({
  session: {user:{id:email}},
  profile: {authenticated:true, allBranches:true, email, role:"ceo", permissions:[]},
});
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return {promise,resolve};
}
function truth(branch, count, partial=false) {
  return {
    scope:{mode:"branch",networkWide:false,queryBranch:branch,displayBranch:branch},
    summary:{count},kpis:{qr_scans:count},
    staffMerged:[{branch,name:"fixture",scans:count}], dailyTrend:[{count}],
    branchComparison:[{branch_id:branch,qr_scans:count}], branchScans:[{branch_id:branch,count}],
    integrity:{ok:true}, partial,
    note:partial ? "Review stats for today only (timeout)." : null,
  };
}
async function finish(request, value) {
  await act(async () => { request.resolve(value); await request.promise; });
}
beforeEach(() => { mockRbac=profile("account-a@example.test"); fetchUnifiedReviewTruth.mockReset(); });
afterEach(() => jest.useRealTimers());

test("delayed previous branch/date response never overwrites the now-scoped review data", async () => {
  const old=deferred(), fresh=deferred();
  fetchUnifiedReviewTruth.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(({branch,range})=>useReviewIntelligenceData({branch,selectedRange:range}),{initialProps:{branch:"khobar",range:"7d"}});
  rerender({branch:"riyadh",range:"today"});
  expect(result.current).toMatchObject({branch:"riyadh",selectedRange:"today",kpis:null,summary:null,loading:true});
  await finish(fresh,truth("riyadh",8));
  expect(result.current.kpis.qr_scans).toBe(8);
  await finish(old,truth("khobar",99));
  expect(result.current.branch).toBe("riyadh");
  expect(result.current.kpis.qr_scans).toBe(8);
  expect(result.current.staffMerged[0].branch).toBe("riyadh");
  expect(result.current.error).toBe("");
});

test("account change with identical branch and range immediately hides earlier verified evidence", async () => {
  const initial=deferred(), other=deferred(), oldRefresh=deferred();
  fetchUnifiedReviewTruth.mockReturnValueOnce(initial.promise).mockReturnValueOnce(oldRefresh.promise).mockReturnValueOnce(other.promise);
  const observed=[];
  const {result,rerender}=renderHook(()=>{
    const current=useReviewIntelligenceData({branch:"khobar",selectedRange:"7d"});
    observed.push({account:mockRbac.profile.email, kpis:current.kpis});
    return current;
  });
  await finish(initial,truth("khobar",101));
  act(()=>{ result.current.reload(); });
  mockRbac=profile("account-b@example.test");
  rerender();
  expect(result.current.kpis).toBeNull();
  expect(result.current.staffMerged).toEqual([]);
  expect(observed.filter(v=>v.account==="account-b@example.test").every(v=>v.kpis===null)).toBe(true);
  await finish(other,truth("khobar",7));
  await finish(oldRefresh,truth("khobar",202));
  expect(result.current.kpis.qr_scans).toBe(7);
  expect(result.current.loading).toBe(false);
});

test("timeout preserves only verified same-scope values, is marked partial and ignores late completion", async () => {
  jest.useFakeTimers();
  const initial=deferred(), late=deferred();
  fetchUnifiedReviewTruth.mockReturnValueOnce(initial.promise).mockReturnValueOnce(late.promise);
  const {result}=renderHook(()=>useReviewIntelligenceData({branch:"khobar",selectedRange:"7d"}));
  await finish(initial,truth("khobar",12));
  act(()=>{ result.current.reload(); jest.advanceTimersByTime(12000); });
  expect(result.current).toMatchObject({loading:false,partial:true,kpis:{qr_scans:12}});
  expect(result.current.error).toMatch(/Last verified result retained/);
  await finish(late,truth("khobar",88));
  expect(result.current.kpis.qr_scans).toBe(12);
  expect(result.current.partial).toBe(true);
});

test("mismatched scope and Today-only fallback cannot become broader-period values",async()=>{
  const partial=deferred(), mismatched=deferred();
  fetchUnifiedReviewTruth.mockReturnValueOnce(partial.promise).mockReturnValueOnce(mismatched.promise);
  const {result}=renderHook(()=>useReviewIntelligenceData({branch:"khobar",selectedRange:"month"}));
  await finish(partial,truth("khobar",9,true));
  expect(result.current).toMatchObject({loading:false,partial:true,kpis:null,summary:null});
  act(()=>{result.current.reload();});
  await finish(mismatched,truth("jeddah",90));
  expect(result.current).toMatchObject({branch:"khobar",partial:true,kpis:null,staffMerged:[]});
});

test("scope cleanup cancels stale timer and unauthorized/skip never fetches or exposes evidence",async()=>{
  jest.useFakeTimers();
  const old=deferred(), fresh=deferred();
  fetchUnifiedReviewTruth.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(({branch,skip})=>useReviewIntelligenceData({branch,skip}),{initialProps:{branch:"khobar",skip:false}});
  act(()=>{jest.advanceTimersByTime(11000);});
  rerender({branch:"riyadh",skip:false});
  act(()=>{jest.advanceTimersByTime(1000);});
  expect(result.current).toMatchObject({branch:"riyadh",loading:true,error:"",partial:false});
  await finish(fresh,truth("riyadh",5));
  mockRbac={profile:{authenticated:false}};
  rerender({branch:"riyadh",skip:false});
  expect(result.current).toMatchObject({kpis:null,summary:null,loading:false});
  expect(fetchUnifiedReviewTruth).toHaveBeenCalledTimes(2);
  await finish(old,truth("khobar",77));
  expect(result.current.kpis).toBeNull();
  rerender({branch:"riyadh",skip:true});
  expect(result.current.kpis).toBeNull();
  expect(fetchUnifiedReviewTruth).toHaveBeenCalledTimes(2);
});


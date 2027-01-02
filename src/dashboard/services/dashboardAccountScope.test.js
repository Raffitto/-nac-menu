import { commercialCacheKey, dashboardAccountScope, weeklyCacheKey, assertDashboardSession } from "./dashboardAccountScope";
import { cachedDashboardQuery, cachedRpcQuery, invalidateDashboardQueryCache, peekDashboardQueryCache } from "./dashboardQueryCache";

const profile={authenticated:true,email:"manager@example.invalid",role:"gm",permissions:["b","a"],branchIds:["khobar"],allBranches:false};
const session=id=>({user:{id,email:profile.email}});

beforeEach(()=>{process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();});
test("same account stable despite permission sort but new ID/permissions/logout/mismatched email changes or denies scope",()=>{
  const a=dashboardAccountScope(profile,session("a"));
  expect(dashboardAccountScope({...profile,permissions:["a","b"]},session("a"))).toBe(a);
  expect(dashboardAccountScope(profile,session("b"))).not.toBe(a);
  expect(dashboardAccountScope({...profile,permissions:["a"]},session("a"))).not.toBe(a);
  expect(dashboardAccountScope(profile,null)).toBeNull();
  expect(dashboardAccountScope({...profile,assignmentPending:true},session("a"))).toBeNull();
  expect(dashboardAccountScope(profile,{user:{id:"b",email:"other@example.invalid"}})).toBeNull();
});
test("same branch and dates cannot reuse another account's commercial, weekly or nested RPC cache",async()=>{
  const a=dashboardAccountScope(profile,session("a")),b=dashboardAccountScope(profile,session("b"));
  const key=scope=>commercialCacheKey("khobar",30,null,scope);
  await cachedDashboardQuery(key(a),async()=>({data:100}));
  expect(peekDashboardQueryCache(key(b))).toBeUndefined();
  await cachedDashboardQuery(weeklyCacheKey("khobar","2026-12-26",a),async()=>({data:100}));
  expect(peekDashboardQueryCache(weeklyCacheKey("khobar","2026-12-26",b))).toBeUndefined();
  const client={rpc:jest.fn().mockResolvedValueOnce({data:100}).mockResolvedValueOnce({data:200})};
  await cachedRpcQuery(client,"rollup",{}, {accountScope:a});
  expect(await cachedRpcQuery(client,"rollup",{}, {accountScope:b})).toEqual({data:200});
  expect(client.rpc).toHaveBeenCalledTimes(2);
});
test("session check verifies actual SDK identity and refuses logout/changed session",async()=>{
  const client={auth:{getSession:jest.fn().mockResolvedValueOnce({data:{session:session("a")}})
    .mockResolvedValueOnce({data:{session:session("b")}}).mockResolvedValueOnce({data:{session:null}})}};
  await expect(assertDashboardSession(client,"a")).resolves.toBe("a");
  await expect(assertDashboardSession(client,"a")).rejects.toThrow(/account changed/);
  await expect(assertDashboardSession(client,"a")).rejects.toThrow(/account changed/);
});

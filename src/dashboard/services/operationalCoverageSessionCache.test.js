import { waitFor } from "@testing-library/react";
import { fetchOperationalCoverage } from "./operationalCoverageService";
import { dashboardAccountScope,coverageCacheKey } from "./dashboardAccountScope";
import { invalidateDashboardQueryCache,peekDashboardQueryCache } from "./dashboardQueryCache";

let mockIdentity="a",mockWastage=100,mockPending=false,finishPending;
const session=()=>({data:{session:mockIdentity?{user:{id:mockIdentity,email:mockIdentity+"@example.invalid"}}:null}});
const fromTable=table=>{
  const chain={
    select(){return chain;},eq(){return chain;},in(){return chain;},order(){return chain;},limit(){return chain;},
    then(resolve,reject){
      if(table==="commerce_orders"&&mockPending)return new Promise(r=>{finishPending=r;}).then(resolve,reject);
      const data=table==="inventory_movements"?[{movement_type:"wastage",total_cost:mockWastage,effective_at:"2027-01-01T12:00:00Z"}]:[];
      return Promise.resolve({data,error:null}).then(resolve,reject);
    },
  };return chain;
};
const mockClient={auth:{getSession:jest.fn()},from:jest.fn()};
jest.mock("../../lib/supabase",()=>({get supabase(){return mockClient;}}));

const scopeFor=id=>dashboardAccountScope({authenticated:true,email:id+"@example.invalid",allBranches:true},
  {user:{id,email:id+"@example.invalid"}});
const argsFor=id=>({branchId:"khobar",asOfDate:"2027-01-02",accountIdentity:id,accountScope:scopeFor(id)});
beforeEach(()=>{
  jest.clearAllMocks();process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();
  mockIdentity="a";mockWastage=100;mockPending=false;finishPending=null;
  mockClient.auth.getSession.mockImplementation(async()=>session());
  mockClient.from.mockImplementation(fromTable);
});

test("real coverage source caches only same authenticated account scope",async()=>{
  expect((await fetchOperationalCoverage(argsFor("a"))).wastage.value).toBe(100);
  const reads=mockClient.from.mock.calls.length;
  expect((await fetchOperationalCoverage(argsFor("a"))).wastage.value).toBe(100);
  expect(mockClient.from).toHaveBeenCalledTimes(reads);
  mockIdentity="b";mockWastage=200;
  expect((await fetchOperationalCoverage(argsFor("b"))).wastage.value).toBe(200);
  expect(mockClient.from.mock.calls.length).toBeGreaterThan(reads);
  await expect(fetchOperationalCoverage(argsFor("a"))).rejects.toMatchObject({code:"dashboard_account_scope"});
  mockIdentity=null;
  await expect(fetchOperationalCoverage({branchId:"khobar"})).rejects.toMatchObject({code:"dashboard_account_scope"});
});

test("coverage result issued under previous account is rejected and cannot populate old warm cache",async()=>{
  mockPending=true;
  const pending=fetchOperationalCoverage(argsFor("a"));
  const rejected=expect(pending).rejects.toMatchObject({code:"dashboard_account_scope"});
  await waitFor(()=>expect(finishPending).toEqual(expect.any(Function)));
  mockIdentity="b";finishPending({data:[],error:null});
  await rejected;
  expect(peekDashboardQueryCache(coverageCacheKey("khobar","2027-01-02",scopeFor("a")))).toBeUndefined();
});

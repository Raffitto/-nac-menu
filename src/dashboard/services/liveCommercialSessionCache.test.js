import { waitFor } from "@testing-library/react";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { dashboardAccountScope,commercialCacheKey } from "./dashboardAccountScope";
import { invalidateDashboardQueryCache,peekDashboardQueryCache } from "./dashboardQueryCache";

let mockIdentity="a",mockGross=115,mockPendingOrder,finishOrder;
const getSession=async()=>({data:{session:mockIdentity?{user:{id:mockIdentity,email:mockIdentity+"@example.invalid"}}:null}});
const fromTable=(table)=>{
    const chain={
      select(){return chain;},eq(){return chain;},gte(){return chain;},lte(){return chain;},
      order(){return chain;},limit(){return chain;},range(){return chain;},
      then(resolve,reject){
        if(table==="commerce_orders"&&mockPendingOrder)return new Promise(r=>{finishOrder=r;}).then(resolve,reject);
        const data=table==="commerce_orders"?[{business_date:"2027-01-01",source_order_id:"1",status:"completed",covers:2,net_sales:mockGross,discount:0}]:[];
        return Promise.resolve({data,error:null}).then(resolve,reject);
      }
    };
    return chain;
  };
const mockClient={
  auth:{getSession:jest.fn()},
  from:jest.fn(),
  rpc:jest.fn(),
};
jest.mock("../../lib/supabase",()=>({get supabase(){return mockClient;}}));
jest.mock("../../lib/askNacVaultApi",()=>({fetchDriveSyncStatus:jest.fn(async()=>({connected:false}))}));

const params={branchId:"khobar",days:1,endDate:"2027-01-01"};
const scopeFor=id=>dashboardAccountScope({authenticated:true,email:id+"@example.invalid",allBranches:true},
  {user:{id,email:id+"@example.invalid"}});
const requestFor=id=>({...params,accountIdentity:id,accountScope:scopeFor(id)});
const orderReads=()=>mockClient.from.mock.calls.filter(([table])=>table==="commerce_orders").length;

beforeEach(()=>{jest.clearAllMocks();process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();mockIdentity="a";mockGross=115;mockPendingOrder=false;finishOrder=null;
  mockClient.auth.getSession.mockImplementation(getSession);
  mockClient.from.mockImplementation(fromTable);
  mockClient.rpc.mockResolvedValue({data:null,error:{code:"PGRST202",message:"function not found"}});
});

test("real singleton service cache deduplicates same account but does not share another account's entry",async()=>{
  expect((await fetchLiveCommercialSnapshot(requestFor("a"))).orders.netSales).toBe(100);
  expect(orderReads()).toBe(1);
  expect((await fetchLiveCommercialSnapshot(requestFor("a"))).orders.netSales).toBe(100);
  expect(orderReads()).toBe(1);
  mockIdentity="b";mockGross=230;
  expect((await fetchLiveCommercialSnapshot(requestFor("b"))).orders.netSales).toBe(200);
  expect(orderReads()).toBe(2);
  await expect(fetchLiveCommercialSnapshot(requestFor("a"))).rejects.toMatchObject({code:"dashboard_account_scope"});
  expect(orderReads()).toBe(2);
});

test("account switch during a real singleton query rejects final result and never caches the old scope",async()=>{
  mockPendingOrder=true;
  const pending=fetchLiveCommercialSnapshot(requestFor("a"));
  const rejected=expect(pending).rejects.toMatchObject({code:"dashboard_account_scope"});
  await waitFor(()=>expect(finishOrder).toEqual(expect.any(Function)));
  mockIdentity="b";
  finishOrder({data:[{business_date:"2027-01-01",source_order_id:"1",status:"completed",covers:2,net_sales:115,discount:0}],error:null});
  await rejected;
  expect(peekDashboardQueryCache(commercialCacheKey("khobar",1,"2027-01-01",scopeFor("a")))).toBeUndefined();
  mockPendingOrder=false;mockGross=230;
  expect((await fetchLiveCommercialSnapshot(requestFor("b"))).orders.netSales).toBe(200);
});

test("direct caller without profile is still account scoped, and logged-out access is refused",async()=>{
  expect((await fetchLiveCommercialSnapshot(params)).orders.netSales).toBe(100);
  mockIdentity="b";mockGross=345;
  expect((await fetchLiveCommercialSnapshot(params)).orders.netSales).toBe(300);
  mockIdentity=null;
  await expect(fetchLiveCommercialSnapshot(params)).rejects.toMatchObject({code:"dashboard_account_scope"});
});

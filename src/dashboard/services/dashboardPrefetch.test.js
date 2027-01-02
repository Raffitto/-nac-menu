import { waitFor } from "@testing-library/react";
import { prefetchManagementSnapshots } from "./dashboardPrefetch";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { fetchWeeklyReportingSnapshot } from "./weeklyReportingService";
import { dashboardAccountScope,weeklyCacheKey } from "./dashboardAccountScope";
import { invalidateDashboardQueryCache,peekDashboardQueryCache } from "./dashboardQueryCache";
import { commercialBusinessDate } from "./commercialDateScope";
import { fetchOperationalCoverage } from "./operationalCoverageService";
import { PERMISSIONS } from "../config/rbac";

const profile={authenticated:true,email:"manager@example.invalid",branchIds:["khobar"],permissions:[PERMISSIONS.VIEW_REPORTS]};
let mockSession={user:{id:"account",email:profile.email}};
jest.mock("../../lib/supabase",()=>({supabase:{auth:{getSession:async()=>({data:{session:mockSession}})}}}));
jest.mock("./liveCommercialDataService",()=>({fetchLiveCommercialSnapshot:jest.fn(async()=>({}))}));
jest.mock("./operationalCoverageService",()=>({fetchOperationalCoverage:jest.fn(async()=>({}))}));
jest.mock("./weeklyReportingService",()=>({fetchWeeklyReportingSnapshot:jest.fn(),
  latestCompletedWeekEnding:()=>"2026-12-26",assertReportAccess:()=>({ok:true})}));

beforeEach(()=>{jest.clearAllMocks();process.env.NAC_QUERY_CACHE="1";invalidateDashboardQueryCache();mockSession={user:{id:"account",email:profile.email}};
  fetchLiveCommercialSnapshot.mockResolvedValue({});fetchOperationalCoverage.mockResolvedValue({});
  fetchWeeklyReportingSnapshot.mockResolvedValue({ok:true,snapshot:{branchId:"khobar",weekEnding:"2026-12-26"}});
});
test("prefetch uses the same account and explicit business date as the 30-day Overview, and same weekly key",async()=>{
  const scope=dashboardAccountScope(profile,mockSession);
  await prefetchManagementSnapshots({branchId:"khobar",profile,includeWeekly:true});
  expect(fetchLiveCommercialSnapshot).toHaveBeenCalledWith({branchId:"khobar",days:30,endDate:commercialBusinessDate(),accountIdentity:"account",accountScope:scope});
  expect(fetchOperationalCoverage).toHaveBeenCalledWith({branchId:"khobar",accountIdentity:"account",accountScope:scope});
  await waitFor(()=>expect(peekDashboardQueryCache(weeklyCacheKey("khobar","2026-12-26",scope))?.ok).toBe(true));
  expect(fetchWeeklyReportingSnapshot).toHaveBeenCalledTimes(1);
});
test("no prefetch on network fallback, unauthorized branch, logout or profile/session email mismatch",async()=>{
  await prefetchManagementSnapshots({branchId:"all",profile,includeWeekly:true});
  await prefetchManagementSnapshots({branchId:"hettin",profile,includeWeekly:true});
  mockSession=null;
  await prefetchManagementSnapshots({branchId:"khobar",profile,includeWeekly:true});
  mockSession={user:{id:"other",email:"other@example.invalid"}};
  await prefetchManagementSnapshots({branchId:"khobar",profile,includeWeekly:true});
  expect(fetchLiveCommercialSnapshot).not.toHaveBeenCalled();
  expect(fetchOperationalCoverage).not.toHaveBeenCalled();
  expect(fetchWeeklyReportingSnapshot).not.toHaveBeenCalled();
});

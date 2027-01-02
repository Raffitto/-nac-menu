/** Idle prefetch for commercial, coverage, and weekly snapshots. */
import { supabase } from "../../lib/supabase";
import { isBranchAllowed } from "../config/rbac";
import { commercialBusinessDate } from "./commercialDateScope";
import { cachedDashboardQuery } from "./dashboardQueryCache";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";
import { fetchOperationalCoverage } from "./operationalCoverageService";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding, assertReportAccess } from "./weeklyReportingService";
import { assertDashboardSession, dashboardAccountScope, dashboardSessionIdentity, readDashboardSession, weeklyCacheKey } from "./dashboardAccountScope";

export async function prefetchManagementSnapshots({branchId="khobar",profile,includeWeekly=false}={}){
  try{
    const branch=branchId;
    if(!branch||["all","network","unavailable"].includes(branch)||!isBranchAllowed(profile,branch))return;
    const session=await readDashboardSession(supabase);
    const identity=dashboardSessionIdentity(session);
    const accountScope=dashboardAccountScope(profile,session);
    if(!identity||!accountScope)return;
    // The service owns and verifies this account's commercial cache key.
    fetchLiveCommercialSnapshot({branchId:branch,days:30,endDate:commercialBusinessDate(),accountIdentity:identity,accountScope}).catch(()=>{});
    fetchOperationalCoverage({branchId:branch,accountIdentity:identity,accountScope}).catch(()=>{});
    if(!includeWeekly||!assertReportAccess({profile,branchId:branch}).ok)return;
    const weekEnding=latestCompletedWeekEnding();
    cachedDashboardQuery(
      weeklyCacheKey(branch,weekEnding,accountScope),
      async()=>{
        await assertDashboardSession(supabase,identity);
        const result=await fetchWeeklyReportingSnapshot({branchId:branch,weekEnding,getProfile:()=>profile});
        await assertDashboardSession(supabase,identity);
        return result;
      },
      {shouldCache:value=>!value?.suppressed&&!value?.sourceErrors?.length},
    ).catch(()=>{});
  }catch{/* background prefetch is optional, never bypass auth */}
}

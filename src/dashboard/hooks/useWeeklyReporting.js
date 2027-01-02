import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useRbacOptional } from "../context/RbacContext";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding, assertReportAccess } from "../services/weeklyReportingService";
import {
  cachedDashboardQuery, invalidateDashboardQueryCache, peekDashboardQueryCache,
} from "../services/dashboardQueryCache";
import { assertDashboardSession, dashboardAccountScope, dashboardSessionIdentity, weeklyCacheKey, DashboardAccountScopeError } from "../services/dashboardAccountScope";

function matches(snapshot, branchId, weekEnding) {
  return snapshot?.branchId === branchId && snapshot?.weekEnding === weekEnding;
}

function emptyState(key, loading = false) {
  return {key,snapshot:null,loading,error:null};
}

export function useWeeklyReporting({
  branchId = "khobar",
  weekEnding,
  profile,
  enabled = true,
  progressive = false,
} = {}) {
  const rbac = useRbacOptional();
  const resolvedProfile = profile || rbac?.profile;
  const session = rbac?.session;
  const accountScope = dashboardAccountScope(resolvedProfile, session);
  const accountIdentity = dashboardSessionIdentity(session);
  const resolvedWeek = weekEnding || latestCompletedWeekEnding();
  const authorized = Boolean(enabled && accountScope && assertReportAccess({profile:resolvedProfile,branchId}).ok);
  const key = JSON.stringify([accountScope,branchId,resolvedWeek,authorized]);
  const cacheKey = weeklyCacheKey(branchId,resolvedWeek,accountScope);
  const peeked = authorized ? peekDashboardQueryCache(cacheKey) : undefined;
  const initialSnapshot = !peeked?.suppressed && matches(peeked?.snapshot,branchId,resolvedWeek) ? peeked.snapshot : null;
  const [state,setState] = useState(()=>({key,snapshot:initialSnapshot,loading:authorized&&!initialSnapshot,error:null}));
  const reqIdRef=useRef(0);
  const currentKey=useRef(key); currentKey.current=key;
  const currentAccount=useRef(accountScope); currentAccount.current=accountScope;
  const profileRef=useRef(resolvedProfile); profileRef.current=resolvedProfile;

  const load=useCallback(async ({bypass=false}={})=>{
    if(currentKey.current!==key)return;
    if(!authorized){++reqIdRef.current;setState(emptyState(key));return;}
    const reqId=++reqIdRef.current;
    const isCurrent=()=>reqId===reqIdRef.current&&currentKey.current===key;
    const update=fn=>setState(old=>isCurrent()?fn(old.key===key?old:emptyState(key)):old);
    const scopedCacheKey=weeklyCacheKey(branchId,resolvedWeek,accountScope);
    const warm=!bypass?peekDashboardQueryCache(scopedCacheKey):undefined;
    const warmSnapshot=!warm?.suppressed&&matches(warm?.snapshot,branchId,resolvedWeek)?warm.snapshot:null;
    update(old=>({...old,key,snapshot:warmSnapshot||old.snapshot,loading:!warmSnapshot,error:null}));
    try {
      const checkAccount=async()=>{
        if(currentAccount.current!==accountScope)throw new DashboardAccountScopeError();
        if(supabase&&accountIdentity)await assertDashboardSession(supabase,accountIdentity);
      };
      await checkAccount();
      if(!isCurrent())return;
      const result=await cachedDashboardQuery(
        scopedCacheKey,
        async()=>{
          const response=await fetchWeeklyReportingSnapshot({
            branchId,weekEnding:resolvedWeek,
            getProfile:()=>currentAccount.current===accountScope?profileRef.current:null,
            onPartialSnapshot:progressive?(partial)=>{
              if(!isCurrent()||!matches(partial,branchId,resolvedWeek)||
                 !assertReportAccess({profile:profileRef.current,branchId}).ok)return;
              update(old=>({...old,snapshot:old.snapshot&&!old.snapshot.pendingSources?old.snapshot:partial}));
            }:undefined,
          });
          await checkAccount();
          return response;
        },
        {bypass,shouldCache:value=>currentAccount.current===accountScope&&!value?.suppressed&&!value?.sourceErrors?.length},
      );
      if(!isCurrent())return;
      await checkAccount();
      if(!isCurrent())return;
      if(result?.suppressed){
        update(old=>({...old,snapshot:null,error:result.reason||"Access revoked or branch/date changed."}));
        return;
      }
      if(result?.snapshot&&!matches(result.snapshot,branchId,resolvedWeek))return;
      if(result?.sourceErrors?.includes("commerce_orders")){
        update(old=>({...old,error:"Selected week could not be refreshed. Verified cached week or other available sources are shown; retry.",
          snapshot:old.snapshot&&!old.snapshot.pendingSources&&old.snapshot.commercial?.week?.coverage?.complete?old.snapshot:result.snapshot}));
        return;
      }
      update(old=>({...old,snapshot:result?.snapshot||null,
        error:result?.sourceErrors?.length?"Some sources failed to load. Verified weekly data is shown; retry for missing sources.":null}));
    } catch(err){
      if(isCurrent()&&err?.code==="dashboard_account_scope")invalidateDashboardQueryCache(scopedCacheKey.join("|"));
      update(old=>({...old,snapshot:err?.code==="dashboard_account_scope"?null:old.snapshot,
        error:err?.message||"Unable to refresh weekly snapshot."}));
    } finally{
      update(old=>({...old,loading:false}));
    }
  },[branchId,resolvedWeek,authorized,progressive,key,accountScope,accountIdentity]);

  useEffect(()=>{load();return()=>{reqIdRef.current++;};},[load]);
  const reload=useCallback(()=>{
    invalidateDashboardQueryCache(weeklyCacheKey(branchId,resolvedWeek,accountScope).join("|"));
    return load({bypass:true});
  },[load,branchId,resolvedWeek,accountScope]);
  const visible=state.key===key?state:emptyState(key,authorized);
  return {snapshot:authorized&&matches(visible.snapshot,branchId,resolvedWeek)?visible.snapshot:null,
    loading:visible.loading,error:visible.error,reload,weekEnding:resolvedWeek};
}

export default useWeeklyReporting;

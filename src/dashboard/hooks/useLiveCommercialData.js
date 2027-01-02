import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveCommercialSnapshot } from "../services/liveCommercialDataService";
import { useRbacOptional } from "../context/RbacContext";
import { isBranchAllowed } from "../config/rbac";
import { commercialCacheKey, dashboardAccountScope, dashboardSessionIdentity } from "../services/dashboardAccountScope";
import {
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "../services/dashboardQueryCache";

const COMMERCIAL_LOAD_DEADLINE_MS = 16000;

function sameCommercialScope(snapshot, branchId, days, endDate) {
  return Boolean(
    snapshot
    && snapshot.branchId === branchId
    && snapshot.windowDays === days
    && (snapshot.requestedEndDate || null) === endDate,
  );
}

function hasVerifiedSales(snapshot) {
  return snapshot?.orders?.status !== "unavailable" && snapshot?.orders?.netSales != null;
}

function unavailableSalesSnapshot({ branchId, days, endDate, errors }) {
  return {
    branchId,
    windowDays: days,
    requestedEndDate: endDate,
    fetchedAt: null,
    orders: {
      status: "unavailable",
      netSales: null,
      grossSales: null,
      vatAmount: null,
      covers: null,
      orderCount: null,
      avgCheck: null,
      avgTicket: null,
      latestDate: null,
      earliestDate: null,
      dailySeries: [],
    },
    errors: errors || ["commerce_orders: unavailable"],
  };
}

function withDeadline(promise, ms, fallback) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function emptyState(key, loading = false) {
  return {key,snapshot:null,loading,refreshing:false,error:null};
}

export function useLiveCommercialData({ branchId = "khobar", days = 30, endDate = null, enabled = true, progressive = false } = {}) {
  const rbac=useRbacOptional();
  const accountScope=dashboardAccountScope(rbac?.profile,rbac?.session);
  const accountIdentity=dashboardSessionIdentity(rbac?.session);
  const authorized=Boolean(enabled&&accountScope&&isBranchAllowed(rbac?.profile,branchId));
  const key=JSON.stringify([accountScope,branchId,days,endDate,authorized]);
  const peeked=authorized?peekDashboardQueryCache(commercialCacheKey(branchId,days,endDate,accountScope)):undefined;
  const warmSnapshot=sameCommercialScope(peeked,branchId,days,endDate)?peeked:null;
  const [state,setState]=useState(()=>({...emptyState(key,authorized&&!warmSnapshot),snapshot:warmSnapshot}));
  const reqIdRef=useRef(0);
  const currentKey=useRef(key);currentKey.current=key;
  const stateRef=useRef(state);stateRef.current=state;

  const load=useCallback(async({silent=false}={})=>{
    if(currentKey.current!==key)return;
    if(!authorized){++reqIdRef.current;setState(emptyState(key));return;}
    const reqId=++reqIdRef.current;
    const isCurrent=()=>reqId===reqIdRef.current&&currentKey.current===key;
    const update=fn=>setState(old=>isCurrent()?fn(old.key===key?old:emptyState(key)):old);
    const warm=!silent?peekDashboardQueryCache(commercialCacheKey(branchId,days,endDate,accountScope)):undefined;
    const warmResult=sameCommercialScope(warm,branchId,days,endDate)?warm:null;
    update(old=>({...old,snapshot:warmResult||old.snapshot,
      loading:!silent&&!warmResult,refreshing:silent,error:null}));
    let acceptingPartial=true;
    try{
      // The commercial service owns the cache. This hook gates render and
      // partial/final notifications by the exact account and request scope.
      const result=await withDeadline(
        fetchLiveCommercialSnapshot({branchId,days,endDate,bypassCache:silent,accountScope,accountIdentity,
          onPartialSnapshot:progressive?partial=>{
            if(!acceptingPartial||!isCurrent()||!sameCommercialScope(partial,branchId,days,endDate))return;
            update(old=>({...old,snapshot:!old.snapshot?.pendingSources&&hasVerifiedSales(old.snapshot)?old.snapshot:partial}));
          }:undefined}),
        COMMERCIAL_LOAD_DEADLINE_MS,{__timedOut:true},
      );
      acceptingPartial=false;
      if(!isCurrent())return;
      const retained=stateRef.current.key===key&&hasVerifiedSales(stateRef.current.snapshot);
      if(result?.__timedOut){
        const hasEarly=stateRef.current.key===key&&stateRef.current.snapshot?.pendingSources;
        update(old=>({...old,
          snapshot:old.snapshot?.pendingSources?{...old.snapshot,pendingSources:false,errors:["Remaining connected sources timed out."]}:old.snapshot,
          error:hasEarly?"Verified sales are shown. Remaining sources timed out; retry.":"Completed-order performance did not arrive. Retry."}));
      }else if(!sameCommercialScope(result,branchId,days,endDate)){
        update(old=>({...old,error:"Commercial source returned a different scope; retry."}));
      }else if(result?.errors?.some(message=>message.startsWith("commerce_orders:"))){
        update(old=>({...old,snapshot:hasVerifiedSales(old.snapshot)?old.snapshot:
          {...result,orders:unavailableSalesSnapshot({branchId,days,endDate,errors:result.errors}).orders,pendingSources:false},
          error:retained?"Sales source failed to load. Retry; previously verified values are retained.":
            "Sales source failed to load. Sales figures are Unavailable; other verified sources are shown."}));
      }else{
        update(old=>({...old,snapshot:result||null,
          error:result?.errors?.length?"Some connected sources could not be loaded. Retry for missing data.":null}));
      }
    }catch(err){
      acceptingPartial=false;
      if(isCurrent()&&err?.code==="dashboard_account_scope")invalidateDashboardQueryCache(commercialCacheKey(branchId,days,endDate,accountScope).join("|"));
      update(old=>({...old,snapshot:err?.code==="dashboard_account_scope"?null:
        old.snapshot?.pendingSources?{...old.snapshot,pendingSources:false,errors:[err?.message||"Remaining sources failed."]}:old.snapshot,
        error:err?.message||"Unable to load live commercial snapshot."}));
    }finally{
      update(old=>({...old,loading:false,refreshing:false}));
    }
  },[branchId,days,endDate,authorized,progressive,key,accountScope,accountIdentity]);

  useEffect(()=>{load({silent:false});return()=>{reqIdRef.current++;};},[load]);
  const reload=useCallback(()=>{
    invalidateDashboardQueryCache(commercialCacheKey(branchId,days,endDate,accountScope).join("|"));
    invalidateDashboardQueryCache("rpc|");
    return load({silent:true});
  },[load,branchId,days,endDate,accountScope]);
  const visible=state.key===key?state:emptyState(key,authorized);
  return {snapshot:authorized&&sameCommercialScope(visible.snapshot,branchId,days,endDate)?visible.snapshot:null,
    loading:visible.loading,refreshing:visible.refreshing,error:visible.error,reload};
}

export default useLiveCommercialData;

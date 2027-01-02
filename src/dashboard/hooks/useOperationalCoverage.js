import { useCallback, useEffect, useRef, useState } from "react";
import { useRbacOptional } from "../context/RbacContext";
import { isBranchAllowed } from "../config/rbac";
import { fetchOperationalCoverage } from "../services/operationalCoverageService";
import { invalidateDashboardQueryCache, peekDashboardQueryCache } from "../services/dashboardQueryCache";
import { coverageCacheKey,dashboardAccountScope,dashboardSessionIdentity } from "../services/dashboardAccountScope";

function emptyState(key,loading=false){return {key,coverage:null,loading,error:null};}

export function useOperationalCoverage({branchId="khobar",enabled=true}={}){
  const rbac=useRbacOptional();
  const accountScope=dashboardAccountScope(rbac?.profile,rbac?.session);
  const accountIdentity=dashboardSessionIdentity(rbac?.session);
  const authorized=Boolean(enabled&&accountScope&&isBranchAllowed(rbac?.profile,branchId));
  const key=JSON.stringify([accountScope,branchId,authorized]);
  const peeked=authorized?peekDashboardQueryCache(coverageCacheKey(branchId,"",accountScope)):undefined;
  const warm=peeked?.branchId===branchId?peeked:null;
  const [state,setState]=useState(()=>({...emptyState(key,authorized&&!warm),coverage:warm}));
  const reqIdRef=useRef(0);
  const currentKey=useRef(key);currentKey.current=key;

  const load=useCallback(async({bypass=false}={})=>{
    if(currentKey.current!==key)return;
    if(!authorized){++reqIdRef.current;setState(emptyState(key));return;}
    const reqId=++reqIdRef.current;
    const isCurrent=()=>reqId===reqIdRef.current&&currentKey.current===key;
    const update=fn=>setState(old=>isCurrent()?fn(old.key===key?old:emptyState(key)):old);
    const scopedKey=coverageCacheKey(branchId,"",accountScope);
    const cached=!bypass?peekDashboardQueryCache(scopedKey):undefined;
    const scopedWarm=cached?.branchId===branchId?cached:null;
    update(old=>({...old,coverage:scopedWarm||old.coverage,loading:!scopedWarm,error:null}));
    try{
      const result=await fetchOperationalCoverage({branchId,bypassCache:bypass,accountScope,accountIdentity});
      if(!isCurrent())return;
      if(result?.branchId!==branchId){
        update(old=>({...old,error:"Source coverage returned a different branch; retry."}));
        return;
      }
      update(old=>({...old,coverage:result}));
    }catch(err){
      if(isCurrent()&&err?.code==="dashboard_account_scope")invalidateDashboardQueryCache(scopedKey.join("|"));
      update(old=>({...old,coverage:err?.code==="dashboard_account_scope"?null:old.coverage,
        error:err?.message||"Unable to load source coverage."}));
    }finally{
      update(old=>({...old,loading:false}));
    }
  },[branchId,authorized,key,accountScope,accountIdentity]);

  useEffect(()=>{load();return()=>{reqIdRef.current++;};},[load]);
  const reload=useCallback(()=>{
    invalidateDashboardQueryCache(coverageCacheKey(branchId,"",accountScope).join("|"));
    return load({bypass:true});
  },[load,branchId,accountScope]);
  const visible=state.key===key?state:emptyState(key,authorized);
  return {coverage:authorized&&visible.coverage?.branchId===branchId?visible.coverage:null,
    loading:visible.loading,error:visible.error,reload};
}

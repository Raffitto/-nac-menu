import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useRbac } from "../context/RbacContext";
import { assertReportAccess, formatMinorSar } from "../services/weeklyReportingService";
import {
  compareHistoricalCreatorTrend, fetchHistoricalCreatorEvidence, HISTORICAL_CREATOR_BASIS,
} from "../services/historicalCreatorEvidence";

const DEADLINE_MS=18000;
const PERIODS=[["ytd","YTD"],["mtd","MTD"],["lyYtd","Prior-year matched YTD"],["lyMtd","Prior-year matched MTD"]];

export default function HistoricalSalesEvidencePanel({branchId, weekEnding, snapshot, client=supabase}) {
  const rbac=useRbac();
  const profile=rbac?.profile;
  const accountId=rbac?.session?.user?.id || null;
  const access=assertReportAccess({profile,branchId});
  const authorized=Boolean(client&&accountId&&profile?.authenticated&&!profile.assignmentPending&&access.ok&&access.branchId===branchId);
  const scopeKey=JSON.stringify([accountId,branchId,weekEnding,profile?.role,
    [...(profile?.permissions||[])].sort(),[...(profile?.branchIds||[])].sort(),authorized]);
  const currentKey=useRef(scopeKey);
  currentKey.current=scopeKey;
  const [expanded,setExpanded]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState({key:null,status:"idle",evidence:null});

  useEffect(()=>{
    if(!expanded||!authorized)return undefined;
    const controller=new AbortController();
    let live=true;
    const isCurrent=()=>live&&currentKey.current===scopeKey&&!controller.signal.aborted;
    setState({key:scopeKey,status:"loading",evidence:null});
    const timer=setTimeout(()=>{
      if(isCurrent()){
        setState({key:scopeKey,status:"error",evidence:null});
        controller.abort();
      }
    },DEADLINE_MS);
    fetchHistoricalCreatorEvidence({client,profile,accountId,branchId,weekEnding,signal:controller.signal})
      .then(evidence=>{
        if(isCurrent())setState({key:scopeKey,status:"ready",evidence});
      }).catch(()=>{
        if(isCurrent())setState({key:scopeKey,status:"error",evidence:null});
      }).finally(()=>clearTimeout(timer));
    return ()=>{live=false;clearTimeout(timer);controller.abort();};
    // Scope key encodes the auth/branch/period/permission inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[expanded,attempt,authorized,scopeKey,client]);

  const visible=state.key===scopeKey?state:{status:"loading",evidence:null};
  const evidence=visible.evidence;
  const canonicalTrend=snapshot?.branchId===branchId&&snapshot?.weekEnding===weekEnding&&!snapshot.pendingSources
    ? snapshot.commercial?.trend90:null;
  const comparison=useMemo(()=>compareHistoricalCreatorTrend(evidence,canonicalTrend),[evidence,canonicalTrend]);

  if(!authorized)return null;
  return (
    <article className="nac-p1-card" data-testid="historical-creator-evidence" aria-label="Separate historical Foodics creator report">
      <h3>Historical Foodics creator report</h3>
      <p className="nac-p1-muted">Separate evidence for periods where completed-order history is not fully available. Never added to commercial or P&amp;L figures.</p>
      <button type="button" className="nac-ent-btn nac-ent-btn--secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>
        {expanded?"Hide historical evidence":"Load historical evidence"}
      </button>
      {expanded&&(
        <div>
          {(visible.status==="idle"||visible.status==="loading")&&<p role="status">Reading historical Foodics report…</p>}
          {visible.status==="error"&&<p role="alert">Historical creator evidence unavailable. No missing values have been treated as zero.</p>}
          {evidence&&<>
            <p className="nac-p1-muted">{HISTORICAL_CREATOR_BASIS}</p>
            <div className="nac-p1-table-wrap"><table className="nac-p1-table">
              <thead><tr><th>Period</th><th>Covered reported net</th><th>Checks / covers</th><th>Date evidence</th></tr></thead>
              <tbody>{PERIODS.map(([key,label])=>{
                const p=evidence.periods[key];
                return <tr key={key}>
                  <th>{label}<br/><small>{p.start} to {p.end}</small></th>
                  <td>{formatMinorSar(p.coveredNetMinor)}</td>
                  <td>{p.checks==null?"Unavailable":p.checks.toLocaleString("en-US")+" / "+p.covers.toLocaleString("en-US")}</td>
                  <td>{p.coverage.available}/{p.coverage.expected} dates{p.coverage.complete?"": " · partial"}
                    {p.queriedDays<p.coverage.expected&&<small> · source read incomplete</small>}
                    {p.invalidDates.length>0&&<small> · {p.invalidDates.length} invalid date(s) excluded</small>}
                  </td>
                </tr>;
              })}</tbody>
            </table></div>
            {evidence.failedRanges.length>0&&<p role="status">Some historical source ranges failed to load; their figures are not included. Retry to recover missing evidence.</p>}
            {comparison&&<details className="nac-finance-threshold">
              <summary>Compare available daily sources · last 90 dates</summary>
              <p>{comparison.start} to {comparison.end} · {comparison.creatorDays}/{comparison.expected} creator-report dates; {comparison.canonicalDays}/{comparison.expected} usable canonical dates.</p>
              {comparison.comparedDays===0?<p>There are no overlapping usable daily records to compare. This is not proof that the sources agree.</p>:<>
                <p>{comparison.matchingDays}/{comparison.comparedDays} compared dates agree within SAR 0.02 net and exact checks/covers. {comparison.discrepancies.length} compared dates differ.</p>
                <p className="nac-p1-muted">Only the available overlap is compared; not a reconciliation of the entire historical report.</p>
                {comparison.discrepancies.length>0&&<ul>{comparison.discrepancies.map(row=><li key={row.date}>
                  {row.date}: creator {formatMinorSar(row.creatorNetMinor)} vs completed orders {formatMinorSar(row.canonicalNetMinor)} · delta {formatMinorSar(row.netDeltaMinor)}, checks {row.checkDelta}, covers {row.coverDelta}
                </li>)}</ul>}
              </>}
            </details>}
          </>}
          {(visible.status==="error"||evidence?.failedRanges.length>0)&&<button type="button" className="nac-ent-btn nac-ent-btn--secondary" onClick={()=>setAttempt(n=>n+1)}>Retry historical source</button>}
        </div>
      )}
    </article>
  );
}

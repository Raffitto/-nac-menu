import React,{useState} from "react";
import {SOP_TEMPLATES,sopItems,sopTemplatePlan,createSopRehearsal,respondSop,sopRunSummary,signOffSop} from "../../restaurant/unification/operationalSop";
import PrintPreview from "../print/PrintPreview";
import {sopPrintJob} from "../print/printJobs";
const sampleAnchor={ "opening-v2":"2026-12-24T12:00:00+03:00","closing-v2":"2026-12-25T01:00:00+03:00" };
const time=value=>value?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value)):"";
const blankIssue={actionNote:"",actionOwner:"manager",actionDue:""};
export default function SopReviewPanel(){
 const [templateId,setTemplateId]=useState("opening-v2");
 const [selectedGroup,setSelectedGroup]=useState("room");
 const [runs,setRuns]=useState({});
 const [issueId,setIssueId]=useState(null);
 const [issue,setIssue]=useState(blankIssue);
 const [error,setError]=useState("");
 const [printJob,setPrintJob]=useState(null);
 const template=SOP_TEMPLATES.find(t=>t.id===templateId);
 const plan=sopTemplatePlan(templateId,"khobar");
 const group=plan.find(g=>g.id===selectedGroup)||plan[0];
 const run=runs[templateId];
 const summary=run?sopRunSummary(run):null;
 const changeTemplate=id=>{
  setTemplateId(id);setSelectedGroup(SOP_TEMPLATES.find(t=>t.id===id).groups[0].id);
  setIssueId(null);setIssue(blankIssue);setError("");
 };
 const updateRun=next=>setRuns(previous=>({...previous,[templateId]:next}));
 const start=()=>{setError("");setIssueId(null);setIssue(blankIssue);updateRun(createSopRehearsal(templateId,"sop-demo-"+Date.now(),sampleAnchor[templateId]));};
 const respond=(itemId,state,details={})=>{
  try{updateRun(respondSop(run,{itemId,state,duty:"manager",...details}));setIssueId(null);setIssue(blankIssue);setError("");}
  catch(err){setError(err.message);}
 };
 const sign=()=>{try{updateRun(signOffSop(run,"manager"));setError("");}catch(err){setError(err.message);}};
 return <details className="nac-sop-review">
  <summary><strong>Operational SOPs</strong> · 3 originals, 25 pages</summary>
  <p>Management-distributed 24 Dec 2026. Inactive source templates and fictional rehearsal only; no actual staff, branch schedule, stock or cash-up record is changed.</p>
  <label className="nac-training-select">SOP
   <select value={templateId} onChange={e=>changeTemplate(e.target.value)}>
    {SOP_TEMPLATES.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
   </select>
  </label>
  <p><strong>{template.source.filename}</strong> · {template.source.pages} pages · {template.version}</p>
  {template.notes.map(note=><p key={note}>{note}</p>)}
  <div className="nac-demo-actions">
   <button type="button" onClick={()=>setPrintJob(sopPrintJob(templateId,null))}>Print / Export blank checklist</button>
   {template.anchor&&<button type="button" onClick={start}>{run?"New fictional run":"Start fictional rehearsal"}</button>}
   {run&&<button type="button" onClick={()=>setPrintJob(sopPrintJob(templateId,run))}>Print rehearsal results</button>}
  </div>
  {run&&<div className="nac-sop-summary">
   <p>Fictional Khobar shift · business date {run.businessDate} · anchor {run.timing.anchor==="approved_opening"?"opening time":"last guest departure"} {time(run.anchorIso)} (AST)</p>
   <p>Start {time(run.timing.startsAt)} · MOD walkthrough {time(run.timing.walkthroughAt)} · finish {time(run.timing.endsAt)}</p>
   <p role="status">{summary.pass} pass · {summary.fail} fail · {summary.pending} pending · {summary.signedOff?"Simulated MOD sign-off (not operational)":"Not signed off"}</p>
   <button type="button" disabled={summary.pending>0||summary.signedOff} onClick={sign}>Simulate MOD sign-off</button>
  </div>}
  {!template.anchor&&<p>Uniform standards remain reference only; management approval and role-specific applicability must be resolved before staff assessment.</p>}
  <label className="nac-training-select">Area
   <select value={selectedGroup} onChange={e=>{setSelectedGroup(e.target.value);setIssueId(null);setIssue(blankIssue);setError("");}}>
    {template.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}
   </select>
  </label>
  <p><strong>{group.name}</strong> · source p. {group.sourcePage} · owner: {group.items[0].sourceOwner}. Candidate mapped duty: {group.duty} (review required).</p>
  <ul className="nac-sop-items">{group.items.map(item=>{
   const response=run?.responses[item.id];
   return <li key={item.id}>
    <div><strong>{item.step}. {item.label}</strong><small>{response?.state||"Pending"}</small></div>
    {response?.state==="fail"&&<p>Fictional action: {response.actionNote} · {response.actionOwner} · {response.actionDue} AST</p>}
    {run&&!run.signedOff&&<div className="nac-demo-actions">
     <button type="button" aria-label={"Pass "+item.label} onClick={()=>respond(item.id,"pass")}>Pass</button>
     <button type="button" aria-label={"Fail "+item.label} onClick={()=>{setIssueId(item.id);setIssue(blankIssue);setError("");}}>Fail</button>
     <button type="button" aria-label={"Reset "+item.label} onClick={()=>respond(item.id,"pending")}>Reset</button>
    </div>}
    {issueId===item.id&&<fieldset className="nac-sop-issue"><legend>Fictional corrective action (no real names)</legend>
     <label>Action<input value={issue.actionNote} maxLength={300} onChange={e=>setIssue({...issue,actionNote:e.target.value})}/></label>
     <label>Owner duty<select value={issue.actionOwner} onChange={e=>setIssue({...issue,actionOwner:e.target.value})}>
       {["manager","supervisor","waiter","barista","food_runner","cleaner","maintenance","receptionist","cashier"].map(d=><option key={d}>{d}</option>)}
     </select></label>
     <label>Due time (AST)<input type="time" value={issue.actionDue} onChange={e=>setIssue({...issue,actionDue:e.target.value})}/></label>
     <button type="button" onClick={()=>respond(item.id,"fail",issue)}>Record fictional failure</button>
    </fieldset>}
   </li>;
  })}</ul>
  {error&&<p role="alert">{error}</p>}
  {group.photoSlots.length>0&&<div><strong>Khobar reference photos · not supplied</strong>
   <ul>{group.photoSlots.map(p=><li key={p.label}>{p.label} — approved actual site photo pending</li>)}</ul></div>}
  {printJob&&<PrintPreview job={printJob} onClose={()=>setPrintJob(null)}/>}
 </details>;
}

import React,{useState} from "react";
import {rehearsalQuestions,rehearsalAnswer,rehearsalAnswerPrintJob} from "../../restaurant/unification/rehearsalIntelligence";
import PrintPreview from "../print/PrintPreview";
import ReconciliationEvidenceDrawer from "./ReconciliationEvidenceDrawer";
import "./demo-evidence.css";

export default function RehearsalIntelligence({run,context,onNavigate}){
  const questions=rehearsalQuestions(context);
  const [selected,setSelected]=useState(null);
  const [printing,setPrinting]=useState(false);
  const [evidenceOpen,setEvidenceOpen]=useState(false);
  // Recalculate on every change; never retain an answer from a revoked view or old run.
  const answer=rehearsalAnswer(run,selected,context);
  if(!questions.length)return null;
  return <section className="nac-demo-evidence nac-rehearsal-intelligence" aria-label="Guided intelligence rehearsal">
    <header><div><strong>Ask NAC · Guided rehearsal</strong>
      <p>Local test evidence only. These prepared questions use the same run as Inventory, Reports and Reviews; no live AI request.</p></div></header>
    <label className="nac-training-select">Management question
      <select value={answer?selected:""} onChange={e=>{setSelected(e.target.value);setPrinting(false);}}>
        <option value="">Choose a question</option>
        {questions.map(q=><option key={q.id} value={q.id}>{q.label}</option>)}
      </select>
    </label>
    {answer&&<div className="nac-rehearsal-answer" aria-live="polite">
      <small>{answer.source} · Guided evidence</small>
      <h3>{answer.headline}</h3>
      <dl>{answer.details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {answer.columns&&<div className="nac-demo-table-wrap"><table>
        <thead><tr>{answer.columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{answer.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=>j===0?<th key={j} scope="row">{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table></div>}
      <p className="nac-training-note">{answer.caveat}</p>
      <details><summary>Source references ({answer.sources.length})</summary><ul className="nac-training-sources">{answer.sources.map((s,i)=><li key={i}>{s}</li>)}</ul></details>
      <div className="nac-demo-actions">
        <button type="button" onClick={()=>{if(context.canAccessNav(answer.question.view)===true)onNavigate(answer.question.view);}}>Open source workspace</button>
        <button type="button" onClick={()=>setPrinting(true)}>Print answer / Save PDF</button>
      </div>
    </div>}
    <div className="nac-recon-trigger-bar">
      <span className="nac-recon-trigger-copy">
        <strong>Source Reconciliation (26 Dec):</strong> 6 drifts · 1 Sea Bass exception · 7 Jan cards · Cheesecake blocked
      </span>
      <button type="button" className="nac-recon-trigger-btn" onClick={()=>setEvidenceOpen(true)}>
        Inspect Reconciliation Evidence
      </button>
    </div>
    {printing&&answer&&<PrintPreview key={answer.runId+":"+answer.question.id} job={rehearsalAnswerPrintJob(answer)} onClose={()=>setPrinting(false)}/>}
    <ReconciliationEvidenceDrawer open={evidenceOpen} onClose={()=>setEvidenceOpen(false)}/>
  </section>;
}

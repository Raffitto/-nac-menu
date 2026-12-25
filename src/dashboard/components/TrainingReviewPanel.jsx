import React,{useState} from "react";
import {TRAINING_MODULES,trainingSections,trainingReviewSummary} from "../../restaurant/unification/trainingReview";
import "./demo-evidence.css";
import SopReviewPanel from "./SopReviewPanel";
import PrintPreview from "../print/PrintPreview";
import {trainingPrintJob} from "../print/printJobs";

export default function TrainingReviewPanel({reviewed,onToggle,onReset,showSop=false}) {
  const [selected,setSelected]=useState("menu");
  const [printJob,setPrintJob]=useState(null);
  const module=TRAINING_MODULES.find(m=>m.id===selected);
  const summary=trainingReviewSummary(reviewed);
  const count=summary.reduce((sum,m)=>sum+m.reviewed,0);
  const total=summary.reduce((sum,m)=>sum+m.total,0);
  return <section className="nac-demo-evidence nac-training-review" aria-label="Local training source review">
    <header><div><strong>Staff training · source review</strong><p>Management-distributed 23 Dec 2026 · rehearsal only.</p></div><span>{count}/{total} reviewed</span></header>
    <p>8 training modules · 9 registered PDFs. Check reference sections for presentation preparation, not employee certification.</p>
    <label className="nac-training-select">Training module
      <select value={selected} onChange={event=>setSelected(event.target.value)}>
        {TRAINING_MODULES.map(m=>{const s=summary.find(row=>row.id===m.id);return <option key={m.id} value={m.id}>{m.title} · {s.reviewed}/{s.total}</option>;})}
      </select>
    </label>
    <h3>{module.title} <small>· {module.audience}</small></h3>
    <ul className="nac-training-sources">{module.sources.map(doc=><li key={doc.filename}>{doc.language} · {doc.pages} pages · <span>{doc.filename}</span></li>)}</ul>
    {module.note&&<p className="nac-training-note">{module.note}</p>}
    <fieldset><legend>Reference sections · mark reviewed locally</legend>
      {trainingSections(module).map(s=><label className="nac-training-row" key={s.key}>
        <input type="checkbox" checked={reviewed[s.key]===true} onChange={()=>onToggle(s.key)}/>
        <span>{s.title}<small>{s.language} · p{s.from!==s.to?"p":""}. {s.from}{s.to!==s.from?"–"+s.to:""}</small></span>
      </label>)}
    </fieldset>
    <p role="status">{count} of {total} reference sections marked reviewed. No staff result or sign-off recorded.</p>
    <div className="nac-demo-actions"><button type="button" onClick={onReset} disabled={count===0}>Reset local checklist</button>
      <button type="button" onClick={()=>setPrintJob(trainingPrintJob(selected,reviewed))}>Print / Export source checklist</button></div>
    {printJob&&<PrintPreview job={printJob} onClose={()=>setPrintJob(null)}/>}
    {showSop&&<SopReviewPanel/>}
  </section>;
}

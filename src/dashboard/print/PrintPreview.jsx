import React,{useEffect,useId,useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./print-preview.css";

// Only explicit, structured data is rendered. Never clone the app DOM or print hidden panels.
export default function PrintPreview({job,onClose}) {
  const [selected,setSelected]=useState(()=>new Set(job.sections.map(s=>s.id)));
  const headingId=useId();
  const closeRef=useRef(null);
  useEffect(()=>{
    const previous=document.activeElement;
    document.body.classList.add("nac-print-preview-open");
    closeRef.current?.focus();
    return ()=>{document.body.classList.remove("nac-print-preview-open");previous?.focus?.();};
  },[]);
  const sections=job.sections.filter(s=>selected.has(s.id));
  const toggle=id=>setSelected(previous=>{const next=new Set(previous);next.has(id)?next.delete(id):next.add(id);return next;});
  return createPortal(<div className="nac-print-surface" role="dialog" aria-modal="true" aria-labelledby={headingId}
    onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();onClose();}if(event.key==="Tab"){
      const controls=[...event.currentTarget.querySelectorAll("button:not([disabled]),input:not([disabled])")];
      if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}
      else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}
    }}}>
    <div className="nac-print-tools">
      <div className="nac-print-toolbar"><h2 id={headingId}>Print / Export</h2>
        <button type="button" ref={closeRef} onClick={onClose}>Close</button>
        <button type="button" disabled={!sections.length} onClick={()=>window.print()}>Print / Save PDF</button></div>
      <fieldset><legend>Select sections to include</legend>
        {job.sections.map(s=><label key={s.id}><input type="checkbox" checked={selected.has(s.id)} onChange={()=>toggle(s.id)}/>{s.title}</label>)}
      </fieldset>
    </div>
    <article className={"nac-print-paper"+(job.landscape?" nac-print-landscape":"")}>
      <header><p className="nac-print-brand">NAC</p><h1>{job.title}</h1><p>{job.context}</p><p className="nac-print-disclaimer">{job.notice}</p></header>
      {!sections.length&&<p className="nac-print-empty">Select at least one section.</p>}
      {sections.map(s=><section key={s.id} className="nac-print-section">
        <h2>{s.title}</h2>
        {s.notice&&<p className="nac-print-disclaimer">{s.notice}</p>}
        {s.image&&/^data:image\/(?:png|jpeg|webp);base64,/i.test(s.image)&&<img src={s.image} alt={s.imageAlt||s.title}/>}
        {s.paragraphs?.map((p,i)=><p key={i} className="nac-print-paragraph">{p}</p>)}
        {s.columns&&<table><thead><tr>{s.columns.map((column,i)=><th key={i} scope="col">{column}</th>)}</tr></thead>
          <tbody>{s.rows?.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell??"Unavailable"}</td>)}</tr>)}</tbody></table>}
      </section>)}
    </article>
  </div>,document.body);
}

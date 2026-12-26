import React,{useState} from "react";
import {sundayWeekStart,shiftReportWeek,weeklyStockReport,WEEKLY_REPORTS} from "../../restaurant/unification/weeklyStockReport";
import {buildWeeklyStockWorkbook,weeklyStockPrintJob} from "../exportCenter/weeklyStockWorkbook";
import {downloadXlsxBuffer} from "../../platform/spreadsheet/excelWorkbook";
import PrintPreview from "../print/PrintPreview";
export default function WeeklyStockReports({run,report}){
  const [week,setWeek]=useState(()=>sundayWeekStart(report.businessDate));
  const [type,setType]=useState("waste");
  const [print,setPrint]=useState(null);
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const r=weeklyStockReport(run,type,week);
  async function download(){
    setBusy(true);setStatus("");
    try{
      const file=await buildWeeklyStockWorkbook(run,type,week);
      downloadXlsxBuffer(file,"NAC-DEMO-"+type+"-"+week+".xlsx");
      setStatus("Synthetic report generated. Check your Downloads.");
    }catch{setStatus("Report generation failed. Try again.");}finally{setBusy(false);}
  }
  return <section className="nac-stock-rehearsal" aria-label="Weekly departmental reports">
    <h3>Weekly departmental reports</h3>
    <p>Sunday–Saturday · {r.start} to {r.end}. Recorded demo entries only; no actual weekly coverage.</p>
    <div className="nac-demo-actions">
      <button type="button" onClick={()=>setWeek(w=>shiftReportWeek(w,-1))}>Previous week</button>
      <button type="button" onClick={()=>setWeek(sundayWeekStart(report.businessDate))}>Rehearsal week</button>
      <button type="button" onClick={()=>setWeek(w=>shiftReportWeek(w,1))}>Next week</button>
    </div>
    <label className="nac-training-select">Report<select value={type} onChange={e=>{setType(e.target.value);setStatus("");}}>{Object.entries(WEEKLY_REPORTS).map(([id,s])=><option key={id} value={id}>{s.title}</option>)}</select></label>
    <p>{r.entries.length} recorded {r.entries.length===1?"entry":"entries"} · {r.capturedDates.length}/7 days with entries · {r.rows.length} grouped item / unit / destination rows.</p>
    <div className="nac-demo-actions">
      <button type="button" onClick={()=>setPrint(weeklyStockPrintJob(run,type,week))}>Print weekly report</button>
      <button type="button" disabled={busy} onClick={download}>{busy?"Preparing…":"Export selected Excel report"}</button>
    </div>
    {status&&<p role="status">{status}</p>}
    {print&&<PrintPreview job={print} onClose={()=>setPrint(null)}/>}
  </section>;
}

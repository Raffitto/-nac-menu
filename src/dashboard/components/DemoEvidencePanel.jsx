import React,{useState} from "react";
import StockRehearsalPanel from "./StockRehearsalPanel";
import WeeklyStockReports from "./WeeklyStockReports";
import PrintPreview from "../print/PrintPreview";
import {demoPrintJob} from "../print/printJobs";
import { demoEvidenceReport } from "../../restaurant/unification/demoEvidence";
import "./demo-evidence.css";
const sar=v=>v==null?"Unavailable":(v/100).toFixed(2)+" SAR";
export default function DemoEvidencePanel({run,view,onAction,onNewRun}) {
  const report=demoEvidenceReport(run);
  const [printJob,setPrintJob]=useState(null);
  return <section className="nac-demo-evidence" aria-label="Local synthetic rehearsal">
    <header><div><strong>Local synthetic rehearsal · Khobar</strong><p>Not a live transaction. No payment, stock or Foodics write.</p></div><span>{report.businessDate}</span></header>
    <p className="nac-demo-id">Run {report.runId} · Order {report.orderId} · {report.status}</p>
    <div className="nac-demo-metrics">
      <div><span>Unpaid test bill</span><strong>{sar(report.unpaidMinor)}</strong></div>
      <div><span>Discount</span><strong>{sar(report.discountMinor)}</strong></div>
      <div><span>Theoretical ingredient cost</span><strong>{sar(report.theoreticalCostMinor)}</strong></div>
      <div><span>Demo movement lines</span><strong>{report.movementCount}</strong></div>
    </div>
    {view==="food-bible" && <p>Recipe version {report.recipeVersionId}. Approved for this synthetic fixture only. No operational recipe activation.</p>}
    {view==="reports" && <div><p>Revenue not recognized. Sample entries affect projected stock only; actual inventory is untouched.</p>
      <div className="nac-demo-actions"><button type="button" onClick={()=>onAction("example-entries")} disabled={run.exampleEntries}>Record synthetic waste, transfer and staff meal</button></div></div>}
    <StockRehearsalPanel key={"stock-"+run.runId} run={run} report={report} view={view} onAction={onAction}/>
    {view==="reports"&&<WeeklyStockReports key={"weekly-"+run.runId} run={run} report={report}/>}
    {view==="reviews" && <div><p>{report.reviewRedirects} synthetic QR redirect {report.reviewRedirects===1?"event":"events"}. No posted Google review count is claimed.</p>
      <div className="nac-demo-actions"><button type="button" onClick={()=>onAction("review-redirect")} disabled={run.reviewRedirectRecorded}>Record synthetic QR redirect</button></div></div>}
    <div className="nac-demo-actions"><button onClick={()=>onAction("accept")} disabled={report.status!=="ordered"}>Accept demo order</button>
      <button onClick={()=>onAction("discount")} disabled={run.discounted||report.status==="cancelled"}>Apply 10% test discount</button>
      <button onClick={()=>onAction("replay")} disabled={report.status!=="accepted"}>Replay acceptance</button>
      <button onClick={()=>onAction("cancel")} disabled={report.status==="cancelled"}>Cancel demo order</button>
      <button onClick={onNewRun}>New rehearsal</button>
      <button type="button" onClick={()=>setPrintJob({view,job:demoPrintJob(run,view)})}>Print / Export this view</button></div>
    {printJob?.view===view&&<PrintPreview job={printJob.job} onClose={()=>setPrintJob(null)}/>}
    <p role="status">Last result: {report.lastResult.replaceAll("_"," ")}. Same rehearsal follows you across accessible dashboard views.</p>
  </section>;
}

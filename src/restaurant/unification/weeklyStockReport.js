// Source-aligned synthetic only, never a production / official Marlon workbook.
// v3 week starts Sunday. A blank cell means no recorded demonstration entry,
// not a verified zero or actual coverage of that day.
import {addDecimal,compareDecimal} from "../../inventory/inventoryIntelligence";
import {demoEvidenceReport} from "./demoEvidence";
import {eachIsoDateInclusive} from "../../dashboard/exportCenter/dateRange";
export const WEEKLY_REPORTS=Object.freeze({
  waste:{title:"MARLON WASTAGE",type:"waste"},
  transfer:{title:"MARLON TRANSFER",type:"transfer"},
  "staff-meal":{title:"MARLON STAFF FOOD",type:"staff-meal"},
});
export const WEEKDAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
function date(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||""))throw Error("Select a valid reporting date.");
  const d=new Date(value+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error("Select a valid reporting date.");
  return d;
}
const iso=d=>d.toISOString().slice(0,10);
export function sundayWeekStart(value){
  const d=date(value); d.setUTCDate(d.getUTCDate()-d.getUTCDay());return iso(d);
}
export function shiftReportWeek(start,offset){
  const d=date(start);if(d.getUTCDay()!==0||![-1,1].includes(offset))throw Error("Invalid week shift.");
  d.setUTCDate(d.getUTCDate()+offset*7);return iso(d);
}
const CATEGORY={finished_product:"Product items",preparation:"Production",ingredient:"Raw materials"};
export function weeklyStockReport(run,type,weekStart){
  const report=demoEvidenceReport(run);
  const spec=WEEKLY_REPORTS[type];
  if(!spec||!Object.hasOwn(WEEKLY_REPORTS,type))throw Error("Unknown weekly report.");
  const start=weekStart||sundayWeekStart(report.businessDate);
  if(sundayWeekStart(start)!==start)throw Error("Week must start Sunday.");
  const end=date(start);end.setUTCDate(end.getUTCDate()+6);
  const dates=eachIsoDateInclusive(start,iso(end));
  const included=report.reconciliation.entries.filter(r=>r.type===type&&dates.includes(r.businessDate));
  const byKey=new Map(),seen=new Set();
  included.forEach(entry=>{
    if(entry.synthetic!==true||entry.branchId!==report.branchId||!entry.itemId.startsWith(report.runId+":")||
       seen.has(entry.sourceKey)||!entry.canonicalUnit||compareDecimal(entry.canonicalQuantity,"0")<=0)throw Error("Inconsistent synthetic report evidence.");
    seen.add(entry.sourceKey);
    const dest=type==="transfer"?entry.destination:"";
    if(type==="transfer"&&!dest)throw Error("Transfer destination missing.");
    // Destination is part of the grouping; do not aggregate unlike destinations, units or record types.
    const key=JSON.stringify([entry.department,entry.kind,entry.recordType,entry.itemId,entry.canonicalUnit,dest]);
    const row=byKey.get(key)||{key,department:entry.department,category:CATEGORY[entry.kind],item:entry.item,itemId:entry.itemId,recordType:entry.recordType,sku:null,unit:entry.canonicalUnit,destination:dest,
      quantities:Array(7).fill(null),total:"0",unitCostMinor:entry.unitCostMinor??null,costMinor:0,reasons:new Set(),references:[]};
    const i=dates.indexOf(entry.businessDate);
    row.quantities[i]=addDecimal(row.quantities[i]??"0",entry.canonicalQuantity);
    row.total=addDecimal(row.total,entry.canonicalQuantity);
    if(row.unitCostMinor!==entry.unitCostMinor)row.unitCostMinor=null;
    row.costMinor=row.costMinor==null||entry.costMinor==null?null:row.costMinor+entry.costMinor;
    if(entry.reason)row.reasons.add(entry.reason);
    row.references.push(entry.sourceRow);
    byKey.set(key,row);
  });
  const rows=[...byKey.values()].map(r=>({...r,reasons:[...r.reasons]})).sort((a,b)=>
    a.department.localeCompare(b.department)||a.category.localeCompare(b.category)||a.item.localeCompare(b.item)||a.destination.localeCompare(b.destination));
  return {type,title:spec.title,branchId:report.branchId,runId:report.runId,start,end:iso(end),dates,rows,entries:included,
    capturedDates:[...new Set(included.map(e=>e.businessDate))].sort(),coverageComplete:false,
    costMinor:rows.some(r=>r.costMinor==null)?null:rows.reduce((a,r)=>a+r.costMinor,0)};
}

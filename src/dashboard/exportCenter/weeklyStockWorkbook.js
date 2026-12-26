import {buildXlsxBuffer} from "../../platform/spreadsheet/excelWorkbook";
import {WEEKDAYS,weeklyStockReport} from "../../restaurant/unification/weeklyStockReport";
const DAY_HEADERS=r=>WEEKDAYS.map((d,i)=>d+" "+r.dates[i].slice(5));
const money=n=>n==null?null:n/100;
const number=n=>n==null?null:Number(n);
export const WEEKLY_NOTICE="SYNTHETIC ONLY — partial recorded entries, not the official Marlon workbook or actual stock. Unrecorded days are blank, not zero. No real SKU.";
function cols(r){return ["Department","Classification","Item","SKU","Unit","Recorded total",...DAY_HEADERS(r),r.type==="transfer"?"Transfer to":"Reason", "Unit estimate SAR","Estimated SAR"];}
function weekRows(r){return r.rows.map(x=>[x.department,x.category,x.item,x.sku,x.unit,number(x.total),...x.quantities.map(number),r.type==="transfer"?x.destination:x.reasons.join("; "),money(x.unitCostMinor),money(x.costMinor)]);}
const traceCols=["Business date","Batch","Department","Item","Record type","Synthetic ID","Source reference","Entered quantity","Entered unit","Canonical quantity","Canonical unit","Destination","Reason","Estimate SAR","Treatment"];
function traceRows(r){return r.entries.map(x=>[x.businessDate,x.batch,x.department,x.item,x.recordType,x.itemId,x.sourceRow,number(x.quantity),x.unit,number(x.canonicalQuantity),x.canonicalUnit,x.destination,x.reason,money(x.costMinor),x.note]);}
export function weeklyStockPrintJob(run,type,weekStart){
  const r=weeklyStockReport(run,type,weekStart);
  // Split dense summary and source details. Each report is independently printable.
  return {title:r.title+" · weekly rehearsal",context:"Khobar · "+r.start+" to "+r.end+" · "+r.runId,notice:WEEKLY_NOTICE,landscape:true,
    sections:[
      {id:"summary",title:"Recorded weekly quantities",notice:"Partial coverage: "+(r.capturedDates.join(", ")||"no entries")+". Blank day = not recorded. Totals are recorded entries only.",
       columns:["Item / department","Unit","Recorded total",...DAY_HEADERS(r),r.type==="transfer"?"Transfer to":"Reason","Unit SAR","Estimate SAR"],rows:r.rows.map(x=>[x.item+" · "+x.department+" · "+x.category,x.unit,x.total,...x.quantities.map(v=>v??"—"),r.type==="transfer"?x.destination:x.reasons.join("; "),money(x.unitCostMinor)??"—",money(x.costMinor)??"—"])},
      {id:"trace",title:"Source entry trace",notice:"Synthetic source rows; not approved operational movements.",columns:["Date / batch","Department / item","Source reference","Entered","Canonical","Destination / reason","Estimate SAR","Treatment"],rows:r.entries.map(x=>[x.businessDate+" · "+x.batch,x.department+" · "+x.item,x.sourceRow,x.quantity+" "+x.unit,x.canonicalQuantity+" "+x.canonicalUnit,x.destination||x.reason||"—",money(x.costMinor)??"—",x.note])}
    ]};
}
export function weeklyStockWorkbookSheets(run,type,weekStart){
  const r=weeklyStockReport(run,type,weekStart);
  const context=[WEEKLY_NOTICE, "Khobar",r.start,r.end,r.runId];
  return [
    {name:r.title,layout:{headerRow:4,widths:[15,20,38,13,14,16,14,14,14,14,14,14,14,32,18,18]},aoa:[[r.title+" · SYNTHETIC"],context,["Recorded dates",r.capturedDates.join(", ")||"None","Coverage","Partial only"],cols(r),...weekRows(r)]},
    {name:"Source entries",layout:{headerRow:3,widths:[15,12,15,35,15,42,24,15,16,16,16,30,30,16,42]},aoa:[["SYNTHETIC SOURCE TRACE"],context,traceCols,...traceRows(r)]}
  ];
}
export async function buildWeeklyStockWorkbook(run,type,weekStart){
  return buildXlsxBuffer(weeklyStockWorkbookSheets(run,type,weekStart));
}

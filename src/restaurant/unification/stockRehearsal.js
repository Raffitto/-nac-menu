// In-memory demonstration adapter. Uses the existing decimal/UOM and recipe
// planner; never calls a stock, Foodics, spreadsheet or payment API.
import {addDecimal,subtractDecimal,multiplyDecimal,compareDecimal,convertToCanonicalQuantity,normalizeMeasurementUnit} from "../../inventory/inventoryIntelligence";
import {planEligibleKitchenConsumption} from "../inventory/consumptionEligibility";
import {resolveBusinessDate} from "./businessDate";

const SOURCE="synthetic_approved_fixture";
const DEPARTMENTS=["BOH","BAR"];
export const ENTRY_TYPES=["waste","transfer","staff-meal"];
export const BATCHES=["AM","Closing"];
export function stockDemoCatalog(run){
  const id=run.runId;
  return [
    ...run.recipe.lines.map(l=>({id:l.ingredientId,recordType:"inventory",kind:"ingredient",department:"BOH",name:l.name,unit:l.unit,opening:"1",unitCostMinor:l.unitCostMinor})),
    {id:run.item.catalogueItemId,recordType:"product",kind:"finished_product",department:"BOH",name:run.recipe.name,unit:"portion"},
    {id:id+":bar-lemon",recordType:"inventory",kind:"ingredient",department:"BAR",name:"Demo lemon juice",unit:"litre",opening:"2",unitCostMinor:1200},
    {id:id+":bar-prep",recordType:"inventory",kind:"preparation",department:"BAR",name:"Demo prepared syrup",unit:"litre",opening:"1",unitCostMinor:800},
    {id:id+":bar-drink",recordType:"product",kind:"finished_product",department:"BAR",name:"Demo finished drink",unit:"portion"},
  ];
}
function quantity(raw,allowZero=false){
  if(typeof raw!=="string"||!/^\d{1,6}(\.\d{1,6})?$/.test(raw)||(!allowZero&&compareDecimal(raw,"0")<=0))throw Error("Enter a valid "+(allowZero?"non-negative":"positive")+" quantity.");
  return addDecimal(raw,"0");
}
const label=s=>typeof s==="string"?s.trim().slice(0,120):"";
function canonical(row,raw,unit,allowZero=false){
  const q=quantity(raw,allowZero);
  if(row.unit==="portion"){
    if(unit!=="portion"||compareDecimal(q,String(Math.floor(Number(q))))!==0)throw Error("Finished products require whole portions.");
    return q;
  }
  if(!normalizeMeasurementUnit(unit))throw Error("Select a measured source unit.");
  return convertToCanonicalQuantity({quantity:q,originalUnit:unit,canonicalUnit:row.unit}).canonicalQuantity;
}
function minor(q,cost){return Number.isSafeInteger(cost)&&cost>=0?Math.round(Number(multiplyDecimal(q,String(cost)))):null;}
function sumMinor(rows){return rows.some(r=>r==null)?null:rows.reduce((a,b)=>a+b,0);}
function recipeShadow(run,item,qty){
  if(item.id!==run.item.catalogueItemId)return {costMinor:null,reason:"Recipe version not mapped"};
  const p=planEligibleKitchenConsumption({source:SOURCE,recipe:run.recipe,item:{...run.item,id:run.runId+":shadow",quantity:qty},triggerStatus:"accepted"});
  return p.post?{costMinor:p.foodCostMinor,recipeVersionId:run.recipe.versionId,reason:"Recipe estimate only — not a second stock deduction"}:{costMinor:null,reason:p.reason};
}
function assertScope(run){
  if(!run.synthetic||run.branchId!=="khobar"||run.source!==SOURCE||!/^nac-demo-[a-z0-9-]{1,64}$/.test(run.runId))throw Error("Synthetic Khobar run required.");
}
export function recordStockDemoEntry(run,input){
  assertScope(run);
  const catalog=stockDemoCatalog(run);
  const item=catalog.find(i=>i.id===input.itemId&&i.recordType===input.recordType);
  if(!item||!ENTRY_TYPES.includes(input.type)||!DEPARTMENTS.includes(input.department)||item.department!==input.department||!BATCHES.includes(input.batch))throw Error("Select a matching department, item, record type and batch.");
  if(input.type==="transfer"&&item.kind==="finished_product")throw Error("Transfer requires a raw material or preparation.");
  if(input.type==="staff-meal"&&item.department!=="BOH")throw Error("Staff food requires a BOH ingredient, preparation or menu portion.");
  if(input.type==="waste"&&!label(input.reason))throw Error("Waste reason required.");
  if(input.type==="transfer"&&!label(input.destination))throw Error("Receiving location required.");
  const q=canonical(item,input.quantity,input.unit);
  const sourceRow=label(input.sourceRow);
  if(!sourceRow)throw Error("Source row/reference required (for duplicate prevention).");
  const businessDate=resolveBusinessDate(run.occurredAt,"06:00").date;
  const ref=[run.runId,businessDate,input.department,input.batch,sourceRow.toLowerCase()].join("|");
  if((run.stockEntries||[]).some(e=>e.sourceKey===ref))throw Error("Source reference already recorded in this batch.");
  const shadow=item.recordType==="product"?recipeShadow(run,item,q):null;
  const entry={id:run.runId+":entry-"+((run.stockEntries||[]).length+1),sourceKey:ref,sourceRow,businessDate,branchId:"khobar",synthetic:true,
    type:input.type,department:item.department,batch:input.batch,itemId:item.id,recordType:item.recordType,kind:item.kind,item:item.name,
    quantity:quantity(input.quantity),unit:input.unit,canonicalQuantity:q,canonicalUnit:item.unit,reason:label(input.reason),destination:label(input.destination),
    projectedOut:item.recordType==="inventory",unitCostMinor:shadow?recipeShadow(run,item,"1").costMinor:item.unitCostMinor??null,costMinor:shadow?shadow.costMinor:minor(q,item.unitCostMinor),recipeVersionId:shadow?.recipeVersionId||null,
    note:shadow?shadow.reason:"Direct projected outflow in rehearsal only"};
  return {...run,stockEntries:[...(run.stockEntries||[]),entry],stockRevision:(run.stockRevision||0)+1,lastResult:"synthetic_entry_recorded"};
}
export function stockReconciliation(run,salesStock=[]){
  assertScope(run);
  const entries=run.stockEntries||[];
  const rows=stockDemoCatalog(run).filter(i=>i.recordType==="inventory").map(i=>{
    const sales=salesStock.find(s=>s.ingredientId===i.id);
    const use=sales?sales.theoreticalConsumption:(i.department==="BAR"?"0":null);
    const out=type=>entries.filter(e=>e.projectedOut&&e.itemId===i.id&&e.type===type).reduce((a,e)=>addDecimal(a,e.canonicalQuantity),"0");
    const waste=out("waste"),transfer=out("transfer"),staffFood=out("staff-meal");
    const projected=use==null?null:subtractDecimal(subtractDecimal(subtractDecimal(subtractDecimal(i.opening,use),waste),transfer),staffFood);
    const count=run.stockCounts?.[i.id];
    const current=count?.revision===(run.stockRevision||0);
    const variance=current&&projected!=null?subtractDecimal(count.quantity,projected):null;
    return {...i,salesUse:use,waste,transfer,staffFood,projected,count:count?.quantity??null,countState:!count?"Not counted":current?"Simulated count":"Stale — recount",variance,
      varianceCostMinor:variance==null?null:minor(variance,i.unitCostMinor),negative:projected!=null&&compareDecimal(projected,"0")<0};
  });
  return {rows,entries,wasteCostMinor:sumMinor(entries.filter(e=>e.type==="waste").map(e=>e.costMinor)),transferCostMinor:sumMinor(entries.filter(e=>e.type==="transfer").map(e=>e.costMinor)),staffMealCostMinor:sumMinor(entries.filter(e=>e.type==="staff-meal").map(e=>e.costMinor)),shadowRows:entries.filter(e=>!e.projectedOut).length};
}
export function recordStockDemoCount(run,input){
  assertScope(run);
  const item=stockDemoCatalog(run).find(i=>i.recordType==="inventory"&&i.id===input.itemId);
  if(!item)throw Error("Select an inventory item to count.");
  const q=quantity(input.quantity,true);
  return {...run,stockCounts:{...run.stockCounts,[item.id]:{quantity:q,revision:run.stockRevision||0}},lastResult:"simulated_count_recorded"};
}
export function sampleStockInputs(run){
  const c=stockDemoCatalog(run);
  const make=(i,type,quantity,unit,extra)=>({itemId:i.id,recordType:i.recordType,department:i.department,type,quantity,unit,batch:"Closing",sourceRow:"demo-"+type+"-"+i.kind,...extra});
  return [make(c[0],"waste","0.05","kilogram",{reason:"Synthetic preparation waste"}),make(c[1],"transfer","0.1","kilogram",{destination:"Synthetic receiving location"}),make(c[2],"staff-meal","1","portion",{}),
    make(c[3],"waste","100","millilitre",{reason:"Synthetic bar spillage"}),make(c[4],"transfer","0.2","litre",{destination:"Synthetic receiving location"})];
}

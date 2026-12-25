import {SOP_TEMPLATES,sopTemplatePlan,sopRunSummary} from "../../restaurant/unification/operationalSop";
import {demoEvidenceReport} from "../../restaurant/unification/demoEvidence";
import {TRAINING_MODULES,trainingSections} from "../../restaurant/unification/trainingReview";
import {branchDashboardName} from "../config/branchDisplayConfig";
const sar=v=>v==null?"Unavailable":(v/100).toFixed(2)+" SAR";
const val=v=>v==null||v===""?"Unavailable":String(v);
const kg=v=>v==null?"Unavailable":v+" kg";
const amount=(v,u)=>v==null?"Unavailable":v+" "+u;
const table=(id,title,columns,rows,notice)=>({id,title,columns,rows,notice});
const facts=(id,title,rows,notice)=>table(id,title,["Field","Value"],rows,notice);
export function demoPrintJob(run,view) {
 const r=demoEvidenceReport(run);
 const sections=[];
 // Explicit per-view allowlist. Do not print data from other navigation permissions.
 if(view==="overview"){
  sections.push(facts("overview","Rehearsal summary",[
   ["Unpaid test bill",sar(r.unpaidMinor)],["Discount",sar(r.discountMinor)],["Theoretical ingredient cost",sar(r.theoreticalCostMinor)],["Movement lines",r.movementCount]
  ]));
 } else if(view==="food-bible"){
  sections.push(table("recipe","Synthetic recipe",["Ingredient","Quantity per portion","Unit"],run.recipe.lines.map(l=>[l.name,l.quantity,l.unit]),"Synthetic fixture only · "+r.recipeVersionId));
 } else if(view==="inventory"){
  sections.push(table("stock","Theoretical inventory",["Ingredient","Opening","Theoretical use","Closing","Measured"],r.stock.map(s=>[s.name,kg(s.quantity),kg(s.theoreticalConsumption),kg(s.theoreticalEnd),"Not measured"]),"Actual stock and variance not measured."));
  sections.push(table("reconciliation","Projected stock and simulated count",["Department / item","Opening","Order recipe use","Waste","Transfer out","Raw / prep staff food","Projected closing","Count / status","Variance"],r.reconciliation.rows.map(s=>[s.department+" · "+s.name,amount(s.opening,s.unit),amount(s.salesUse,s.unit),amount(s.waste,s.unit),amount(s.transfer,s.unit),amount(s.staffFood,s.unit),amount(s.projected,s.unit),amount(s.count,s.unit)+" · "+s.countState,amount(s.variance,s.unit)]),"Fictional projection only. Count is not a physical measurement; stale counts cannot establish variance."));
 } else if(view==="reports"){
  sections.push(facts("bill","Unpaid test bill", [["Gross",sar(r.grossMinor)],["Discount",sar(r.discountMinor)],["Outstanding",sar(r.unpaidMinor)],["Recognized revenue","Not recognized"]]));
  sections.push(facts("analysis","Theoretical consumption analysis",[["Order recipe cost",sar(r.theoreticalCostMinor)],["Movement lines",r.movementCount],["Waste estimate",sar(r.reconciliation.wasteCostMinor)],["Transfer value",sar(r.reconciliation.transferCostMinor)],["Staff meal estimate",sar(r.reconciliation.staffMealCostMinor)]],"Separate estimates, not added to actual food cost or revenue."));
  for(const [id,title,rows] of [["waste","Waste",r.wasteEntries],["transfer","Transfers",r.transferEntries],["staff-meal","Staff meals",r.staffMealEntries]])
   sections.push(table(id,title,["Department","Item","Amount","Reason / destination","Date / batch","Source ref","Canonical","Estimate","Treatment"],rows.map(s=>[s.department,s.item,s.quantity+" "+s.unit,s.destination||s.reason||"Synthetic staff meal",s.businessDate+" · "+s.batch,s.sourceRow,s.canonicalQuantity+" "+s.canonicalUnit,sar(s.costMinor),s.note]),"Candidate departmental output, one synthetic business date only. Not the official Marlon workbook or a live stock posting."));
 } else if(view==="reviews"){
  sections.push(facts("review","Review tracking",[["Synthetic QR redirects",r.reviewRedirects],["Verified public reviews","Unavailable"]],"A QR redirect is not a posted review."));
 } else throw new Error("Unsupported rehearsal print view");
 return {title:"Restaurant operations rehearsal",context:"Khobar · "+r.businessDate+" · "+r.runId,notice:"SYNTHETIC — NOT LIVE SALES, STOCK OR PAYMENT",sections};
}
export function trainingPrintJob(moduleId,reviewed={}) {
 const module=TRAINING_MODULES.find(m=>m.id===moduleId);
 if(!module)throw new Error("Unknown training module");
 return {title:module.title+" · training source checklist",context:"Management-distributed 23 Dec 2026 · source review only",
 notice:"REFERENCE CHECKLIST — NOT ORIGINAL MANUAL PAGES OR EMPLOYEE CERTIFICATION",
 sections:[...module.sources.map((doc,i)=>({id:"document-"+i,title:doc.language+" source",paragraphs:[doc.filename,doc.pages+" pages",...(doc.sections.length?[]:["Section alignment pending bilingual review."])]})),
 ...trainingSections(module).map(s=>facts(s.key,s.title,[["Source",s.source],["Pages",s.from===s.to?String(s.from):s.from+"–"+s.to],["Locally marked reviewed",reviewed[s.key]===true?"Yes":"No"]])),...(module.note?[{id:"notes",title:"Review notes",paragraphs:[module.note]}]:[])]};
}
const textSections=(prefix,title,fields)=>fields.filter(([,value])=>value!=null&&String(value).trim()).map(([label,value],i)=>({id:prefix+"-"+i,title:title+" · "+label,paragraphs:[String(value)]}));
export function recipePrintJob(snapshots,branchId) {
 if(!snapshots?.length)throw new Error("No recipes selected");
 return {title:snapshots.length===1?snapshots[0].name+" · Recipe":"Food Bible · Selected recipes",context:branchDashboardName(branchId)+" · Canonical recipe snapshot",
 notice:"Recipe documentation, not a stock movement or confirmation of operational approval.",
 sections:snapshots.flatMap((s,i)=>{
  const id="recipe-"+i;const name=s.name;const status=s.sourceDataNeedsReview?"Source needs review":s.archived?"Archived":s.operationallyActive?"Live menu identity — recipe approval not implied":"Not marked live";
  // Repeat source state in every independently selected section.
  const note=status+" · Version "+val(s.versionNumber)+" · "+val(s.effectiveFrom);
  return [{...facts(id+"-identity",name+" · Details",[["Category",val(s.category)],["Source",typeof s.sourceDocument==="string"?s.sourceDocument:val(s.sourceDocument?.file)],["Yield",[val(s.yieldQuantity),s.yieldUnit].filter(Boolean).join(" ")],["Portion count",val(s.portionCount)],["Portion size",[val(s.portionSize),s.portionUnit].filter(Boolean).join(" ")]],note),image:s.imageDataUrl,imageAlt:name},
  table(id+"-ingredients",name+" · Ingredients",["Ingredient / component","Quantity","Unit","Notes"],(s.ingredients||[]).map(l=>[l.name+(l.isComponent?" (component)":""),val(l.quantity),val(l.unit),l.note||""]),note),
  ...textSections(id,name,[["Preparation",s.method],["Plating",s.plating],["Storage",s.storage],["Quality checks",s.criticalControl],["Equipment",s.utensils],["Allergen reference (verify)",s.allergens]]).map(section=>({...section,notice:note}))];
 })};
}
export function drinkPrintJob(items,sourceName) {
 if(!items?.length)throw new Error("No drinks selected");
 return {title:items.length===1?items[0].name+" · Drink Bible":"Drink Bible · Selected drinks",context:sourceName,
 notice:"Source reference only — unresolved quantities and operational approval remain unverified.",
 sections:items.flatMap((s,i)=>{
  const id="drink-"+i;const note=s.needsReview?"Needs review · "+(s.reviewReasons||[]).join("; "):"Source-complete — not operational approval";
  return [facts(id+"-identity",s.name+" · Details",[["Category",s.category],["Glass",val(s.glass)],["Ice",val(s.ice)],["Garnish",val(s.garnish)],["Portion",val(s.portion)],["Batch",val(s.batch)]],note),
   table(id+"-ingredients",s.name+" · Ingredients",["Ingredient","Quantity","Unit","Notes"],(s.ingredients||[]).map(l=>[l.name,val(l.quantity),val(l.unit),l.notes||""]),note),
   ...textSections(id,s.name,[["Preparation",s.method],["Source notes",s.sourceNotes],["Working notes",s.workingNotes]]).map(section=>({...section,notice:note}))];
 })};
}

export function sopPrintJob(templateId,run=null){
 const t=SOP_TEMPLATES.find(t=>t.id===templateId);if(!t)throw new Error("Unknown SOP");
 if(run&&(run.templateId!==templateId||run.synthetic!==true||run.branchId!=="khobar"))throw new Error("Incompatible rehearsal");
 const plan=sopTemplatePlan(templateId,"khobar");
 const summary=run?sopRunSummary(run):null;
 return {title:t.title+" · "+(run?"fictional rehearsal":"blank checklist"),context:"Khobar · "+t.source.filename+" · "+t.version+(run?" · "+run.businessDate+" · "+run.runId:""),
 notice:run?"SYNTHETIC — NOT A REAL SHIFT OR SIGN-OFF":"INACTIVE SOURCE REVIEW TEMPLATE — NOT OPERATIONAL APPROVAL",
 sections:[
 {id:"source",title:"Source / review conditions",paragraphs:[...t.notes,...(summary?["Pass "+summary.pass+" · Fail "+summary.fail+" · Pending "+summary.pending,"Simulated MOD sign-off: "+(summary.signedOff?"Yes":"No")]:["Shift date: __________________ · MOD: __________________"])]},
 ...plan.map((g,i)=>({id:"area-"+i,title:g.name,notice:"Source p. "+g.sourcePage+" · source owner "+g.items[0].sourceOwner+" · candidate duty "+g.duty+" · inactive",
 columns:["Check","Pass / fail","Action, owner, due time"],rows:g.items.map(item=>{
 const r=run?.responses[item.id];return [item.step+". "+item.label,r?r.state:run?"Pending":"☐ Pass  ☐ Fail",r?.state==="fail"?r.actionNote+" · "+r.actionOwner+" · "+r.actionDue+" AST":run?"":"________________"];
 }),paragraphs:g.photoSlots.map(p=>p.label+" · actual Khobar reference photo not supplied")})),
 {id:"signoff",title:"MOD walkthrough / sign-off",paragraphs:run?["Simulation only. No actual manager signature or operational sign-off recorded."]:["Review date: ____________","Manager / shift lead: __________________","Signature: __________________","Outstanding actions: __________________________________"]}
 ]};
}

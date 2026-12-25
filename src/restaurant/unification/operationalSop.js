// Versioned source-review templates mapped to restaurant_checklist_* concepts.
// No database or API calls. No real staff identity, schedule, sign-off or photo upload.
import {dutyAllows} from "../platform/permissions";
import {trainingReviewAllowed} from "./trainingReview";
import {resolveBusinessDate} from "./businessDate";

const openingDoc={filename:"NAC opening set-up SOP v2.pdf",pages:10,sha256:"6cdb223ccd26db880582b7fa5b2f9626f1fb70b9a975aed7bdf1ef758465d57c"};
const closingDoc={filename:"NAC closing SOP v2.pdf",pages:9,sha256:"b6e298bc2cea5f7338bc5ff2b5ece8391b3d2a3029aad890fcca864f439ef52b"};
const uniformDoc={filename:"SOP Front of House Uniform and Grooming.pdf",pages:6,sha256:"abeebe64d914be36e33fe280b9accd615ab2208c16743cf47a51e818397667fc"};
const group=(id,title,page,duty,sourceOwner,steps,photos=[])=>({id,title,page,duty,sourceOwner,steps,photos});
export const SOP_TEMPLATES=[
 {id:"opening-v2",kind:"opening",version:"2026-12-v2",title:"Opening set-up",source:openingDoc,anchor:"approved_opening",startOffset:-45,signoffOffset:-10,endOffset:0,
 notes:["All NAC units. Relative to approved opening time; no branch schedule update.","MOD briefing 20 minutes before opening; walkthrough and area sign-off 10 minutes before opening. Source p. 1, 10."],
 groups:[
 group("room","Lights, music and AC",2,"manager","MOD",["Entry, faults and main power","Lighting preset and failed bulbs","AC controls, airflow and 21–23°C","Approved shift playlist, volume and prayer-time rules"],["Lighting keypad","AC controls","Music controls"]),
 group("tables","Tables",3,"waiter","Section waiter",["Stability, damage and cleaning","Floor layout and clear walkways","Cover setting and spotless glass/cutlery","Centre items","Reservations and high chairs"],["Full table","Section layout","Dining room set-up"]),
 group("stations","Service stations",4,"waiter","Section waiter",["Clean station and labelled sanitiser","Stock to source par levels","Condiments and expiries","POS, printers and charged terminals"],["Station fully set","Shelves"]),
 group("pass","Pass",5,"food_runner","Food runner",["Clean pass, trays and stands","Heat lamps and plate warmers","Plate inspection","Stock cloths, cutlery, napkins and sauces","Printer, paper and ticket rail","Kitchen handover: specials, availability and allergy marking"],["Pass set-up","Tray set-up"]),
 group("bar","Bar",6,"barista","Barista or bartender",["Clean counter and equipment","Coffee machine, grinder and test espresso","Ice and recorded fridge temperature ≤5°C","Stock rotation and dated prep","Clean glassware and supplies","Notify MOD of unavailable items"],["Counter set-up","Coffee station and fridge","Ice, syrups and juices"]),
 group("toilets","Toilets",7,"cleaner","Cleaner, checked by MOD",["Disinfect touch points","Basins and mirrors","Supplies and dispensers","Fixtures and faults","Floor and bins","Opening cleaning log; source service interval 30 minutes"],["Cubicle standard","Basin and mirror"]),
 group("host","Host point",8,"receptionist","Host",["Entrance, stand and signage","Devices and menus","Bookings and handover to waiter","Floor plan and reserved tables","Door-facing guest greeting"],["Host stand, menu and tablet","Entrance and menu stand","Waiting area"]),
 group("terrace","Terrace",9,"waiter","Terrace waiter",["Weather and MOD decision","Clean furniture and terrace","Shade and climate equipment","Safety and lighting","Table set-up"],["Terrace set-up","Umbrellas and heaters","Terrace station","Station shelves","Table set-up with evening light"])
 ]},
 {id:"closing-v2",kind:"closing",version:"2026-12-v2",title:"Closing",source:closingDoc,anchor:"last_guest_departure",startOffset:0,signoffOffset:35,endOffset:45,
 notes:["Only after last guest leaves; no stripping or mopping in front of seated guests.","MOD debrief at +25 minutes, walkthrough at +35, cash-up and lock-up by +45; source pp. 1, 9. No automatic cash posting."],
 groups:[
 group("stations","Service stations",2,"waiter","Section waiter",["Clear dirty items and bin","Sanitise surfaces","Restock sorted cutlery and supplies","Store condiments; discard expired items","Charge POS and note faults"],["Service station"]),
 group("tables","Tables",3,"waiter","Section waiter",["Clear tables and seats","Sanitise surfaces, chairs and high chairs","Clear under tables before mopping","Clean, store and inspect centre items","Reset to floor plan"],["Tables after close"]),
 group("bar","Bar",4,"barista","Barista or bartender",["Clean coffee machine and grinder tray","Cover, date and inspect perishables","Clean ice tools, wells and sinks","Record fridge temperature ≤5°C and faults","Count key items, waste and next-day order","Switch off equipment except fridges/freezers"],["Coffee machine and counter","Behind the bar"]),
 group("toilets","Toilets",5,"cleaner","Cleaner, checked by MOD",["Disinfect touch points","Basins and mirrors","Supplies and low-stock report","Bins, dry floor and separate tools","Cleaning log and faults"],["Cubicle after close","Basin and mirror"]),
 group("host","Host point",6,"receptionist","Host",["Secure entrance and clean","No-shows and tomorrow's bookings","Charge devices","Lost property log and MOD handover","Clean and store menus"],["Host stand cleared"]),
 group("terrace","Terrace",7,"waiter","Terrace waiter",["Clear and clean","Secure shade","Turn off heating/cooling and gas","Secure furniture and cushions","Lights and terrace access"],["Chairs stacked and covered","Umbrellas closed and tied"]),
 group("floor","Floor",8,"manager","MOD",["AC off","Music off","Indoor lights after tasks finish","Outdoor lights off","Entrance and terrace doors locked last"]),
 group("final","Manager close and sign-off",9,"manager","MOD",["Cash count and POS reconciliation referenced; differences explained","Equipment off verified","Doors locked verified"])
 ]},
 {id:"grooming",kind:"readiness",version:"management-distributed-2026-12-24",title:"FOH uniform and grooming",source:uniformDoc,anchor:null,
 notes:["Reference/blank checklist only. Source p. 5 describes procedures proposed for GM approval; p. 6 lists unresolved uniform standards, including Head Bartender and male host; local adaptations require NAC approval.","Kitchen excluded. Do not assess or record actual employees."],
 groups:[group("pre-shift","Pre-shift checklist",6,"supervisor","Maître d’ or shift lead",["Uniform complete and role-correct","Clothes spotless and pressed","Shoes spotless, no obvious branding","Hair cut close or tied back (see role/grooming reference)","Clean shave or full beard (men)","Light, natural make-up (women)","Clean hands and maintained nails","Fresh breath and no body odour or cheap perfume"]) ]}
];
const getTemplate=id=>SOP_TEMPLATES.find(t=>t.id===id);
export function sopReviewAllowed(context){return trainingReviewAllowed(context)&&context.view==="overview";}
export function sopItems(templateId){
 const t=getTemplate(templateId);if(!t)throw new Error("Unknown SOP");
 return t.groups.flatMap(g=>g.steps.map((label,index)=>({id:t.id+":"+g.id+":"+(index+1),label,duty:g.duty,sourceOwner:g.sourceOwner,page:g.page,step:index+1,group:g.title})));
}
// Read-only plan shaped for the existing checklist table model, not executable import payload.
export function sopTemplatePlan(templateId,branchId){
 if(branchId!=="khobar")throw new Error("Outside local rehearsal branch");
 const t=getTemplate(templateId);if(!t)throw new Error("Unknown SOP");
 return t.groups.map(g=>({id:g.id,branchId,kind:t.kind,name:t.title+" · "+g.title,duty:g.duty,
   active:false,scheduleTimes:[],sourceId:t.id,sourceVersion:t.version,sourcePage:g.page,
   timingAnchor:t.anchor,items:sopItems(t.id).filter(i=>i.group===g.title),
   photoSlots:g.photos.map(label=>({label,branchId,state:"not_supplied"})),
   activationBlocked:true,blockReason:"Review source, duty and relative scheduling; existing service API lacks source/version and MOD issue fields."}));
}
export function sopTiming(templateId,anchorIso){
 const t=getTemplate(templateId);
 if(!t?.anchor||typeof anchorIso!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/.test(anchorIso))return null;
 const ms=Date.parse(anchorIso);if(!Number.isFinite(ms)||new Date(ms+3*3600000).toISOString().slice(0,19)!==anchorIso.slice(0,19))return null;
 const stamp=offset=>new Date(ms+offset*60000).toISOString();
 return {anchor:t.anchor,startsAt:stamp(t.startOffset),walkthroughAt:stamp(t.signoffOffset),endsAt:stamp(t.endOffset)};
}
export function createSopRehearsal(templateId,runId,anchorIso){
 const t=getTemplate(templateId);
 if(!t?.anchor||!/^sop-demo-[a-z0-9-]+$/.test(runId||""))throw new Error("Only synthetic opening/closing rehearsal");
 const timing=sopTiming(templateId,anchorIso);if(!timing)throw new Error("Supply synthetic Riyadh time");
 return {runId,templateId,branchId:"khobar",synthetic:true,anchorIso,businessDate:resolveBusinessDate(anchorIso,"06:00").date,timing,responses:{},signedOff:false};
}
function assertRun(run){
 if(run?.synthetic!==true||run?.branchId!=="khobar"||!/^sop-demo-/.test(run.runId)||!getTemplate(run.templateId)?.anchor)throw new Error("Not synthetic SOP rehearsal");
}
export function respondSop(run,{itemId,state,duty,actionNote="",actionOwner="",actionDue=""}={}){
 assertRun(run);if(run.signedOff)throw new Error("Signed-off rehearsal is locked");
 const item=sopItems(run.templateId).find(i=>i.id===itemId);
 if(!item||!dutyAllows([duty],"checklist_complete")||!(duty==="manager"||duty===item.duty))throw new Error("Duty or item not permitted");
 if(!["pass","fail","pending"].includes(state))throw new Error("Invalid checklist response");
 // Only synthetic role labels, not real staff names. Unresolved issue required before sign-off.
 const note=String(actionNote).trim().slice(0,300),owner=String(actionOwner).trim(),due=String(actionDue).trim();
 if(state==="fail"&&(!note||!dutyAllows([owner],"checklist_complete")||!/^\d{2}:\d{2}$/.test(due)||Number(due.slice(0,2))>23||Number(due.slice(3))>59))throw new Error("Failed item requires action, owner duty and due time");
 const next={...run.responses};
 if(state==="pending")delete next[itemId];else next[itemId]={state,actorDuty:duty,...(state==="fail"?{actionNote:note,actionOwner:owner,actionDue:due}:{})};
 return {...run,responses:next};
}
export function sopRunSummary(run){
 assertRun(run);const items=sopItems(run.templateId);
 const count=state=>items.filter(i=>run.responses[i.id]?.state===state).length;
 return {total:items.length,pass:count("pass"),fail:count("fail"),pending:items.length-count("pass")-count("fail"),signedOff:run.signedOff===true};
}
export function signOffSop(run,duty){
 assertRun(run);if(!dutyAllows([duty],"checklist_configure"))throw new Error("Manager only");
 if(sopRunSummary(run).pending)throw new Error("Complete all checks before walkthrough sign-off");
 return {...run,signedOff:true};
}

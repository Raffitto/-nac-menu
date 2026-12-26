// Management-distributed source index, not an operational training or recipe authority.
// No original PDFs, answer keys, employee identities, or progress persistence.
import { demoEvidenceAllowed } from "./demoEvidence";
import { RBAC_ROLES } from "../../dashboard/config/rbac";

const source = (filename, pages, language, sections) => ({filename,pages,language,sections});
const section = (id, title, from, to=from) => ({id,title,from,to});
export const TRAINING_MODULES = [
  {id:"menu",title:"Menu knowledge",audience:"Front of house",sources:[source("NAC Menu Training Module.pdf",77,"EN",[
    section("induction","Induction and supervised practice",2),section("breakfast","Breakfast",4,13),
    section("plates","Plates, salads and nibbles",14,30),section("mains","Mains",31,41),
    section("sides","Add-ons and sides",42,49),section("desserts","Desserts and grains",50,60),
    section("drinks","Drinks",61,71),section("allergens","Allergen reference review",72,74),
    section("knowledge","Knowledge check",75),section("signoff","Manager sign-off process",77)])],
    note:"Riyadh December 2026 reference. Written quiz threshold 90%; certification requires observation and manager sign-off (pp. 2, 75, 77). Verify branch-effective menu, allergens and January changeover independently."},
  {id:"waiter",title:"Waiter",audience:"Waiters and captains",sources:[source("NAC_Waiter_Training_Manual_v2.pdf",31,"EN",[
    section("station","Station and table preparation",10,12),section("service","Service and ordering",13,17),
    section("delivery","Order follow-up and delivery",18,21),section("bill","Bill presentation",22),
    section("review","Neutral review invitations",23),section("handover","Shift handover",26),
    section("practice","Observed practice",27,29),section("signoff","Sign-off reference",31)])]},
  {id:"runner",title:"Food runner",audience:"Food runners",sources:[source("NAC_FoodRunner_Training_Manual_v2.pdf",20,"EN",[
    section("station","Station setup",7,8),section("pass","Pass checks and timing",9,11),
    section("tray","Tray handling",12),section("takeaway","Takeaway orders",13),section("close","Closing and teamwork",14,15),
    section("practice","Practice",17,19),section("signoff","Observation reference",20)])]},
  {id:"barista",title:"Barista",audience:"Bar team",sources:[source("NAC_Barista_Training_Module_v2.pdf",18,"EN",[
    section("setup","Bar setup",5,7),section("tickets","Ticket reading",8),section("coffee","Espresso and milk technique",9,10),
    section("serve","Presentation",11),section("hygiene","Hygiene and closing",12,13),section("practice","Practice",15,17),
    section("signoff","Observation reference",18)])]},
  {id:"hostess",title:"Hostess",audience:"Reception",sources:[source("NAC_Hostess_Training_Manual_EN_v2.pdf",20,"EN",[
    section("service","Guest arrival and service",5,10),section("phone","Phone standard",11),
    section("reservation","Reservation handling",12,13),section("sevenrooms","SevenRooms reference",14,15),
    section("practice","Practice",17,19),section("signoff","Observation reference",20)]),
    source("NAC_Hostess_Training_Manual_AR_v2.pdf",20,"AR",[])],
    note:"The English manual explicitly references SevenRooms; do not silently substitute NAC OS as operational booking authority. Arabic PDF registered; section alignment and rendering require bilingual review."},
  {id:"housekeeping",title:"Housekeeping",audience:"Housekeeping team",sources:[source("NAC_Housekeeping_Training_Module_v2.pdf",20,"EN",[
    section("equipment","Equipment and chemical safety reference",5,7),section("opening","Opening and during service",8,9),
    section("toilets","Guest toilet checks",10,11),section("polishing","Polishing",12,13),
    section("close","Closing and deep cleaning",14,15),section("practice","Practice",17,19),section("signoff","Observation reference",20)])]},
  {id:"supervisor",title:"Supervisor",audience:"Shift leaders",sources:[source("NAC_Supervisor_Training_Module_v2.pdf",19,"EN",[
    section("roles","Responsibilities and relationships",3,6),section("shift","Shift preparation and service",8,11),
    section("manning","Manning and coaching",12,13),section("incidents","Complaints and incidents",14),
    section("practice","Practice",16,18),section("signoff","Trainer reference",19)])],
    note:"The source organization chart is marked for replacement if actual NAC titles differ (p. 4)."},
  {id:"manager",title:"Restaurant manager",audience:"Managers",sources:[source("NAC_Restaurant_Manager_Training_Module_v2.pdf",17,"EN",[
    section("roles","Responsibilities and relationships",3,6),section("service","Service orchestration",7,9),
    section("guests","Guest satisfaction",10),section("team","Team development",11),section("controls","Administration and controls",12),
    section("practice","Practice",14,16),section("signoff","Trainer reference",17)])],
    note:"The source organization chart is marked for replacement if actual NAC titles differ (p. 4)."},
];
const REVIEW_ROLES = new Set([RBAC_ROLES.DEVELOPER,RBAC_ROLES.BRANCH_GM,RBAC_ROLES.NETWORK_GM]);
export function trainingReviewAllowed(context) {
  return demoEvidenceAllowed(context) && ["overview","food-bible"].includes(context.view)
    && REVIEW_ROLES.has(context.profile?.role)
    && context.canAccessNav("overview") === true && context.canAccessNav("food-bible") === true;
}
export function trainingSections(module) {
  return module.sources.flatMap(doc=>doc.sections.map(s=>({...s,source:doc.filename,language:doc.language,key:module.id+":"+s.id})));
}
const knownKeys = new Set(TRAINING_MODULES.flatMap(trainingSections).map(s=>s.key));
export function toggleReviewSection(state,key) {
  if (!knownKeys.has(key)) return state;
  return {...state,[key]:!state[key]};
}
export function trainingReviewSummary(state={}) {
  return TRAINING_MODULES.map(module=>{
    const sections=trainingSections(module);
    return {id:module.id,total:sections.length,reviewed:sections.filter(s=>state[s.key]===true).length,certified:false};
  });
}

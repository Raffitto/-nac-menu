import {SOP_TEMPLATES,sopItems,sopTemplatePlan,sopTiming,createSopRehearsal,respondSop,sopRunSummary,signOffSop,sopReviewAllowed} from "./operationalSop";
const context={hostname:"localhost",search:"?demo-evidence=1",profile:{authenticated:true,branchScope:"khobar",role:"branch_gm"},view:"overview",canAccessNav:()=>true};
test("source-backed plans are inactive, stable, branch-bound and preserve photos and owner provenance",()=>{
 expect(SOP_TEMPLATES.reduce((n,t)=>n+t.source.pages,0)).toBe(25);
 const items=SOP_TEMPLATES.flatMap(t=>sopItems(t.id));
 expect(items).toHaveLength(88);
 expect(new Set(items.map(i=>i.id)).size).toBe(88);
 const all=SOP_TEMPLATES.flatMap(t=>sopTemplatePlan(t.id,"khobar"));
 expect(all).toHaveLength(17);
 expect(all.every(g=>g.active===false&&g.activationBlocked&&g.scheduleTimes.length===0)).toBe(true);
 expect(all.flatMap(g=>g.photoSlots).every(p=>p.branchId==="khobar"&&p.state==="not_supplied")).toBe(true);
 expect(sopTemplatePlan("opening-v2","khobar")[0]).toMatchObject({sourcePage:2,duty:"manager",timingAnchor:"approved_opening"});
 expect(()=>sopTemplatePlan("opening-v2","riyadh")).toThrow();
});
test("relative timing is based on fictional explicit anchor, closing after midnight keeps prior business date",()=>{
 expect(sopTiming("opening-v2","2026-12-24T12:00:00+03:00")).toEqual({anchor:"approved_opening",startsAt:"2026-12-24T08:15:00.000Z",walkthroughAt:"2026-12-24T08:50:00.000Z",endsAt:"2026-12-24T09:00:00.000Z"});
 const run=createSopRehearsal("closing-v2","sop-demo-test","2026-12-25T01:00:00+03:00");
 expect(run).toMatchObject({businessDate:"2026-12-24",branchId:"khobar",synthetic:true,timing:{walkthroughAt:"2026-12-24T22:35:00.000Z",endsAt:"2026-12-24T22:45:00.000Z"}});
 expect(sopTiming("opening-v2","2026-02-30T12:00:00+03:00")).toBeNull();
 expect(sopTiming("opening-v2","2026-12-24T12:00:00Z")).toBeNull();
 expect(()=>createSopRehearsal("grooming","sop-demo-test","2026-12-24T12:00:00+03:00")).toThrow();
});
test("reject unauthorized duty, failed check needs corrective action, completed run locks after manager-only sign-off",()=>{
 let run=createSopRehearsal("opening-v2","sop-demo-test","2026-12-24T12:00:00+03:00");
 const all=sopItems(run.templateId);
 const waiter=all.find(i=>i.duty==="waiter");
 expect(()=>respondSop(run,{itemId:waiter.id,state:"pass",duty:"cleaner"})).toThrow(/Duty/);
 expect(()=>respondSop(run,{itemId:waiter.id,state:"not_applicable",duty:"waiter"})).toThrow();
 expect(()=>respondSop(run,{itemId:waiter.id,state:"fail",duty:"waiter"})).toThrow(/Failed item/);
 expect(()=>respondSop(run,{itemId:waiter.id,state:"fail",duty:"waiter",actionNote:"Fictional",actionOwner:"manager",actionDue:"99:00"})).toThrow();
 const failed={itemId:waiter.id,state:"fail",duty:"waiter",actionNote:"Fictional glass replacement",actionOwner:"manager",actionDue:"11:50"};
 run=respondSop(run,failed);
 expect(sopRunSummary(run)).toMatchObject({fail:1,pending:all.length-1});
 expect(()=>signOffSop(run,"manager")).toThrow(/Complete all/);
 for(const item of all.filter(i=>i.id!==waiter.id))run=respondSop(run,{itemId:item.id,state:"pass",duty:item.duty});
 expect(()=>signOffSop(run,"waiter")).toThrow(/Manager only/);
 run=signOffSop(run,"manager");
 expect(sopRunSummary(run)).toEqual({total:all.length,pass:all.length-1,fail:1,pending:0,signedOff:true});
 expect(()=>respondSop(run,{itemId:waiter.id,state:"pass",duty:"manager"})).toThrow(/locked/);
 expect(()=>respondSop({...run,synthetic:false},{itemId:waiter.id,state:"pass",duty:"manager"})).toThrow(/Not synthetic/);
});
test("SOP controls are existing manager permission and loopback overview only",()=>{
 expect(sopReviewAllowed(context)).toBe(true);
 for(const delta of [{view:"food-bible"},{hostname:"nac-os.netlify.app"},{profile:{...context.profile,role:"restricted"}},{profile:{...context.profile,branchScope:"riyadh"}},{canAccessNav:()=>false}])expect(sopReviewAllowed({...context,...delta})).toBe(false);
});

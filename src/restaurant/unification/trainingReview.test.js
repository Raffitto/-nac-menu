import { TRAINING_MODULES, trainingSections, trainingReviewAllowed, toggleReviewSection, trainingReviewSummary } from "./trainingReview";
const context={hostname:"localhost",search:"?demo-evidence=1",profile:{authenticated:true,branchScope:"khobar",role:"branch_gm"},view:"overview",canAccessNav:()=>true};
test("training review is loopback-only and confined to existing manager Food Bible and overview access",()=>{
 expect(trainingReviewAllowed(context)).toBe(true);
 expect(trainingReviewAllowed({...context,view:"food-bible"})).toBe(true);
 for(const delta of [{hostname:"nac-os.netlify.app"},{hostname:"preview.netlify.app"},{search:"?demo-evidence=0"},
 {profile:{...context.profile,authenticated:false}},{profile:{...context.profile,assignmentPending:true}},
 {profile:{...context.profile,role:"restricted"}},{profile:{...context.profile,role:"ceo"}},
 {profile:{...context.profile,branchScope:"riyadh"}},{view:"menu"},{view:"inventory"},{canAccessNav:id=>id!=="food-bible"}])
 expect(trainingReviewAllowed({...context,...delta})).toBe(false);
});
test("8 modules and 9 registered originals, all reviewed pointers are in range, Arabic intentionally unaligned",()=>{
 expect(TRAINING_MODULES).toHaveLength(8);
 const documents=TRAINING_MODULES.flatMap(m=>m.sources);
 expect(documents).toHaveLength(9);
 expect(new Set(documents.map(d=>d.filename)).size).toBe(9);
 expect(documents.find(d=>d.language==="AR")).toMatchObject({pages:20,sections:[]});
 for(const doc of documents) for(const row of doc.sections) {
  expect(row.from).toBeGreaterThan(0);expect(row.to).toBeGreaterThanOrEqual(row.from);expect(row.to).toBeLessThanOrEqual(doc.pages);
 }
 const keys=TRAINING_MODULES.flatMap(trainingSections).map(s=>s.key);
 expect(new Set(keys).size).toBe(keys.length);
 expect(keys.length).toBe(58);
});
test("ticks are review only, unknown IDs denied, even a complete checklist never certifies",()=>{
 const initial={};expect(toggleReviewSection(initial,"unknown")).toBe(initial);
 const marked=toggleReviewSection(initial,"menu:induction");
 expect(trainingReviewSummary(marked)[0]).toMatchObject({reviewed:1,certified:false});
 expect(trainingReviewSummary(toggleReviewSection(marked,"menu:induction"))[0].reviewed).toBe(0);
 const all=Object.fromEntries(TRAINING_MODULES.flatMap(trainingSections).map(s=>[s.key,true]));
 expect(trainingReviewSummary(all).every(s=>s.total===s.reviewed&&s.certified===false)).toBe(true);
});

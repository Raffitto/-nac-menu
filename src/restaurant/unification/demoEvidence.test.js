import { advanceDemo, createDemoRun, demoEvidenceAllowed, demoEvidenceReport } from "./demoEvidence";
const profile={authenticated:true,branchScope:"khobar"};
const good={hostname:"localhost",search:"?demo-evidence=1",profile,view:"inventory",canAccessNav:()=>true};
test("local explicit opt-in and staging preview host, signed in, scoped and existing role navigation only",()=>{
  expect(demoEvidenceAllowed(good)).toBe(true);
  expect(demoEvidenceAllowed({...good,hostname:"6b2ee8fefdde2da2015d4c34--nac-os.netlify.app",search:"",production:false})).toBe(true);
  expect(demoEvidenceAllowed({...good,hostname:"preview--nac-os.netlify.app",search:"?demo-evidence=1",production:false})).toBe(true);
  for(const override of [
    {hostname:"nac-os.netlify.app"},
    {hostname:"nac-os.netlify.app",search:"?demo-evidence=1",production:false},
    {hostname:"preview--nac-os.netlify.app",production:true},
    {hostname:"preview--nac-os.netlify.app",search:"?demo-evidence=0"},
    {hostname:"preview.netlify.app"},
    {search:"?demo-evidence=0"},
    {hostname:"preview--nac-os.netlify.app",search:"",profile:{authenticated:false,branchScope:"khobar"}},
    {profile:{authenticated:false,branchScope:"khobar"}},
    {profile:{...profile,branchScope:"riyadh"}},
    {hostname:"preview--nac-os.netlify.app",search:"",profile:{...profile,branchScope:"riyadh"}},
    {view:"menu"},
    {canAccessNav:()=>false},
    {hostname:"preview--nac-os.netlify.app",search:"",canAccessNav:()=>false},
    {profile:{...profile,assignmentPending:true}},
  ]) expect(demoEvidenceAllowed({...good,...override})).toBe(false);
});
test("one synthetic order flows from ordered to accepted and discounted, with stable identities",()=>{
  const run=createDemoRun();
  const first=demoEvidenceReport(run);
  expect(first).toMatchObject({unpaidMinor:37700,theoreticalCostMinor:0,movementCount:0,recognizedRevenueMinor:null,actualStockWritten:false});
  const accepted=advanceDemo(run,"accept");
  const discounted=advanceDemo(accepted,"discount");
  const report=demoEvidenceReport(discounted);
  expect(report).toMatchObject({orderId:first.orderId,itemId:first.itemId,recipeVersionId:first.recipeVersionId,
    unpaidMinor:33930,discountMinor:3770,theoreticalCostMinor:280,movementCount:2,recognizedRevenueMinor:null,paymentCaptured:false});
  expect(report.stock).toEqual([expect.objectContaining({theoreticalConsumption:"0.2",theoreticalEnd:"0.8",actualVariance:null}),
    expect.objectContaining({theoreticalConsumption:"0.04",theoreticalEnd:"0.96",measuredCount:null})]);
  expect(demoEvidenceReport(advanceDemo(discounted,"replay"))).toMatchObject({movementCount:2,theoreticalCostMinor:280,lastResult:"already_consumed"});
  expect(demoEvidenceReport(run)).toEqual(first);
});
test("cancellation reverses once, never reopens or captures a payment",()=>{
  let run=advanceDemo(createDemoRun(),"accept");
  run=advanceDemo(run,"cancel");
  const result=demoEvidenceReport(run);
  expect(result).toMatchObject({unpaidMinor:null,theoreticalCostMinor:0,movementCount:4,recognizedRevenueMinor:null});
  expect(result.stock.every(r=>r.theoreticalEnd==="1")).toBe(true);
  expect(demoEvidenceReport(advanceDemo(run,"cancel")).movementCount).toBe(4);
  expect(demoEvidenceReport(advanceDemo(run,"accept")).lastResult).toBe("order_cancelled");
});
test("no real source, branch or ID is accepted; an unapproved recipe cannot post",()=>{
  const run=createDemoRun();
  expect(()=>createDemoRun("real")).toThrow();
  expect(()=>advanceDemo({...run,source:"foodics"},"accept")).toThrow();
  expect(()=>advanceDemo({...run,branchId:"riyadh"},"accept")).toThrow();
  expect(()=>advanceDemo({...run,recipe:{...run.recipe,consumptionSource:"recovered_evidence"}},"accept")).toThrow();
  const blocked=advanceDemo({...run,recipe:{...run.recipe,approved:false}},"accept");
  expect(demoEvidenceReport(blocked)).toMatchObject({movementCount:0,lastResult:"recipe_not_approved"});
});
test("new run has distinct identities and no inherited movements",()=>{
  const run=advanceDemo(createDemoRun(),"accept");
  const next=createDemoRun("nac-demo-20261224-002");
  expect(next.item.id).not.toBe(run.item.id);
  expect(demoEvidenceReport(next).movementCount).toBe(0);
});

test("synthetic departmental sample rows retain their units and never imply inventory posting or a Google review",()=>{
  const run=advanceDemo(advanceDemo(createDemoRun(),"accept"),"example-entries");
  const report=demoEvidenceReport(advanceDemo(advanceDemo(run,"example-entries"),"review-redirect"));
  expect(report.wasteEntries).toEqual([expect.objectContaining({department:"BOH",quantity:"0.05",unit:"kilogram"}),expect.objectContaining({department:"BAR",quantity:"100",unit:"millilitre"})]);
  expect(report.transferEntries).toEqual([expect.objectContaining({unit:"kilogram",destination:"Synthetic receiving location"}),expect.objectContaining({unit:"litre"})]);
  expect(report.staffMealEntries).toEqual([expect.objectContaining({unit:"portion",quantity:"1"})]);
  expect(report.stock[0].theoreticalEnd).toBe("0.8");
  expect(report).toMatchObject({reviewRedirects:1,verifiedPublicReviews:null,actualStockWritten:false});
  expect(demoEvidenceReport(advanceDemo(advanceDemo(run,"review-redirect"),"review-redirect")).reviewRedirects).toBe(1);
});

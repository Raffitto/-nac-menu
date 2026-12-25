import {createDemoRun,advanceDemo} from "./demoEvidence";
import {rehearsalQuestions,rehearsalAnswer,rehearsalAnswerPrintJob} from "./rehearsalIntelligence";

const context={hostname:"localhost",search:"?demo-evidence=1",profile:{authenticated:true,branchScope:"khobar"},view:"intelligence",canAccessNav:()=>true};
const answer=(run,id)=>rehearsalAnswer(run,id,context);

test("guided answers are gated by explicit local mode, authenticated branch and source workspace permission",()=>{
  expect(rehearsalQuestions(context)).toHaveLength(5);
  const denied=[{hostname:"nac-os.netlify.app"},{search:""},{view:"reports"},{profile:{authenticated:false,branchScope:"khobar"}},{profile:{authenticated:true,branchScope:"riyadh"}},{profile:{...context.profile,assignmentPending:true}},{canAccessNav:()=>false}];
  denied.forEach(o=>{
    expect(rehearsalQuestions({...context,...o})).toEqual([]);
    expect(rehearsalAnswer(null,"bill",{...context,...o})).toBeNull();
  });
  const sourceRestricted={...context,canAccessNav:v=>v==="intelligence"||v==="reports"};
  expect(rehearsalQuestions(sourceRestricted).map(q=>q.id)).toEqual(["bill","daily"]);
  expect(rehearsalAnswer(null,"recipe",sourceRestricted)).toBeNull();
  expect(answer(null,"invented")).toBeNull();
});

test("answers derive from the same run, discount, replay, cancellation and reset",()=>{
  let run=createDemoRun();
  expect(answer(run,"bill").headline).toBe("377.00 SAR outstanding");
  run=advanceDemo(advanceDemo(run,"accept"),"discount");
  expect(answer(run,"bill").headline).toBe("339.30 SAR outstanding");
  expect(answer(run,"bill").details).toContainEqual(["Recognized revenue","Not recognized"]);
  expect(answer(run,"stock").details).toContainEqual(["Order recipe cost","2.80 SAR"]);
  expect(answer(advanceDemo(run,"replay"),"stock").rows).toEqual(answer(run,"stock").rows);
  expect(answer(run,"recipe").sources).toContain(run.recipe.versionId);
  const cancelled=advanceDemo(run,"cancel");
  expect(answer(cancelled,"bill").headline).toMatch(/cancelled/);
  expect(answer(cancelled,"stock").rows[0][5]).toBe("1 kilogram");
  expect(answer(createDemoRun("nac-demo-next"),"bill").sources[0]).toBe("nac-demo-next:order");
});

test("daily entry, stock, weekly report and review answers share evidence and never assert actual coverage",()=>{
  let run=advanceDemo(advanceDemo(createDemoRun(),"accept"),"example-entries");
  const stock=answer(run,"stock");
  expect(stock.rows[0]).toEqual(["Demo olives","0.2 kilogram","0.05 kilogram","0 kilogram","0 kilogram","0.75 kilogram","Not counted","Unavailable"]);
  const daily=answer(run,"daily");
  expect(daily.rows).toEqual([["Waste","2","1/7"],["Transfer","2","1/7"],["Staff meals","1","1/7"]]);
  expect(daily.details).toEqual([["Waste estimate","1.70 SAR"],["Transfer value","3.60 SAR"],["Staff meal estimate","1.40 SAR"]]);
  expect(daily.caveat).toMatch(/Missing days are not zero/);
  expect(daily.sources).toContain("demo-waste-ingredient");
  run=advanceDemo(run,"review-redirect");
  expect(answer(run,"reviews").details).toEqual([["Synthetic QR redirects","1"],["Verified public reviews","Unavailable"]]);
  expect(answer(run,"reviews").headline).toMatch(/unavailable/);
});

test("unknown recipe consumption and stale counts are not presented as zero or measured",()=>{
  let run=createDemoRun();
  const blocked=advanceDemo({...run,recipe:{...run.recipe,approved:false}},"accept");
  expect(answer(blocked,"stock").headline).toMatch(/Projection incomplete/);
  expect(answer(blocked,"stock").rows[0][5]).toBe("Unavailable");
  run=advanceDemo(run,{type:"stock-count",input:{itemId:run.recipe.lines[0].ingredientId,quantity:"0.9"}});
  expect(answer(run,"stock").rows[0][7]).toBe("-0.1 kilogram");
  run=advanceDemo(run,"accept");
  expect(answer(run,"stock").details).toContainEqual(["Stale simulated counts","1"]);
  expect(answer(run,"stock").rows[0][7]).toBe("Unavailable");
});

test("print job contains only selected answer, source refs, and persistent limitations",()=>{
  const run=advanceDemo(advanceDemo(createDemoRun(),"accept"),"discount");
  const job=rehearsalAnswerPrintJob(answer(run,"bill"));
  expect(job.notice).toMatch(/SYNTHETIC/);
  expect(job.sections.map(s=>s.id)).toEqual(["answer","sources"]);
  expect(JSON.stringify(job)).toContain("339.30 SAR");
  expect(JSON.stringify(job)).not.toContain("Demo olives");
  expect(rehearsalAnswerPrintJob(answer(run,"stock")).landscape).toBe(true);
  expect(()=>rehearsalAnswerPrintJob(null)).toThrow();
});

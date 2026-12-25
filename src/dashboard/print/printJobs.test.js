import {demoPrintJob,trainingPrintJob,recipePrintJob,drinkPrintJob} from "./printJobs";
import {advanceDemo,createDemoRun} from "../../restaurant/unification/demoEvidence";
test("each rehearsal view prints only that view's scoped data and labels synthetic truth",()=>{
 let run=advanceDemo(advanceDemo(advanceDemo(createDemoRun(),"accept"),"discount"),"example-entries");
 const reports=demoPrintJob(run,"reports");
 expect(reports.sections.map(s=>s.id)).toEqual(["bill","analysis","waste","transfer","staff-meal"]);
 expect(reports.sections[0].rows).toContainEqual(["Outstanding","339.30 SAR"]);
 expect(reports.sections[0].rows).toContainEqual(["Recognized revenue","Not recognized"]);
 expect(reports.notice).toMatch(/SYNTHETIC/);
 expect(reports.sections[4].rows[0][2]).toBe("1 portion");
 expect(demoPrintJob(run,"inventory").sections[0].rows[0]).toEqual(["Demo olives","1 kg","0.2 kg","0.8 kg","Not measured"]);
 expect(demoPrintJob(run,"reviews").sections.map(s=>s.id)).toEqual(["review"]);
 expect(demoPrintJob(run,"reviews").sections[0].rows).toContainEqual(["Verified public reviews","Unavailable"]);
 expect(()=>demoPrintJob(run,"settings")).toThrow();
});
test("training source checklist never presents original pages or certification",()=>{
 const job=trainingPrintJob("hostess",{"hostess:service":true});
 expect(job.notice).toMatch(/NOT ORIGINAL MANUAL PAGES OR EMPLOYEE CERTIFICATION/);
 expect(job.sections.find(s=>s.id==="hostess:service").rows).toContainEqual(["Locally marked reviewed","Yes"]);
 expect(job.sections.find(s=>s.id==="document-1").paragraphs).toContain("Section alignment pending bilingual review.");
});
test("canonical recipes retain component rows and unknown values, independent sections keep warnings",()=>{
 const job=recipePrintJob([{name:"Test recipe",sourceDataNeedsReview:true,ingredients:[{name:"Sauce",isComponent:true,quantity:0,unit:"kg"},{name:"Salt"}],method:"Method",plating:"Plating",versionNumber:4}], "khobar");
 expect(job.sections[1].rows).toEqual([["Sauce (component)","0","kg",""],["Salt","Unavailable","Unavailable",""]]);
 expect(job.sections.every(s=>s.notice.includes("Source needs review"))).toBe(true);
 expect(job.sections.map(s=>s.title)).toContain("Test recipe · Plating");
 const drink=drinkPrintJob([{name:"Drink",category:"Drinks",needsReview:true,reviewReasons:["Missing unit"],ingredients:[{name:"Syrup",quantity:"10"}]}],"Verified source");
 expect(drink.sections[1].rows).toEqual([["Syrup","10","Unavailable",""]]);
 expect(drink.sections.every(s=>s.notice.includes("Needs review"))).toBe(true);
});
test("departmental print selections preserve source units, references and projection versus simulated count",()=>{
 let run=advanceDemo(advanceDemo(createDemoRun(),"accept"),"example-entries");
 run=advanceDemo(run,{type:"stock-count",input:{itemId:run.recipe.lines[0].ingredientId,quantity:"0.7"}});
 const inventory=demoPrintJob(run,"inventory").sections.find(s=>s.id==="reconciliation");
 expect(inventory.rows[0]).toEqual(["BOH · Demo olives","1 kilogram","0.2 kilogram","0.05 kilogram","0 kilogram","0 kilogram","0.75 kilogram","0.7 kilogram · Simulated count","-0.05 kilogram"]);
 const sections=demoPrintJob(run,"reports").sections;
 expect(sections.find(s=>s.id==="waste").rows[1]).toEqual(expect.arrayContaining(["BAR","100 millilitre","0.1 litre"]));
 expect(sections.find(s=>s.id==="staff-meal").rows[0]).toContain("Recipe estimate only — not a second stock deduction");
});

import {advanceDemo,createDemoRun,demoEvidenceReport} from "./demoEvidence";
import {stockDemoCatalog,recordStockDemoEntry} from "./stockRehearsal";
import {weeklyStockReport,sundayWeekStart,shiftReportWeek} from "./weeklyStockReport";
const example=()=>advanceDemo(advanceDemo(createDemoRun(),"accept"),"example-entries");
const add=(run,index,type,quantity,unit,extra={})=>{
 const i=stockDemoCatalog(run)[index];
 return recordStockDemoEntry(run,{itemId:i.id,recordType:i.recordType,department:i.department,type,quantity,unit,batch:"AM",sourceRow:"extra-"+index,reason:"Test reason",destination:"Other demo branch",...extra});
};
test("Sunday through Saturday, partial coverage, canonical grouping and separate report types",()=>{
 let run=example();run=add(run,0,"waste","50","gram");
 const r=weeklyStockReport(run,"waste");
 expect(r.dates).toEqual(["2026-12-20","2026-12-21","2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26"]);
 expect(r.coverageComplete).toBe(false);
 expect(r.capturedDates).toEqual(["2026-12-24"]);
 expect(r.rows.find(x=>x.item==="Demo olives")).toMatchObject({sku:null,unit:"kilogram",total:"0.1",quantities:[null,null,null,null,"0.1",null,null],costMinor:100,unitCostMinor:1000});
 expect(r.rows.find(x=>x.department==="BAR")).toMatchObject({unit:"litre",total:"0.1"});
 expect(r.entries.every(x=>x.type==="waste")).toBe(true);
 expect(weeklyStockReport(run,"transfer").entries).toHaveLength(2);
 expect(weeklyStockReport(run,"staff-meal").entries).toHaveLength(1);
 expect(weeklyStockReport(run,"waste","2026-12-27")).toMatchObject({rows:[],coverageComplete:false,capturedDates:[]});
 expect(()=>weeklyStockReport(run,"waste","2026-12-24")).toThrow(/Sunday/);
});

test("destination split, source unit and raw staff-food value remain independently traceable",()=>{
 let run=example();
 run=add(run,1,"transfer","100","gram");
 const transfers=weeklyStockReport(run,"transfer");
 expect(transfers.rows.filter(x=>x.item==="Demo cheese").map(x=>x.destination).sort()).toEqual(["Other demo branch","Synthetic receiving location"]);
 run=add(run,0,"staff-meal","150","gram");
 const staff=weeklyStockReport(run,"staff-meal");
 expect(staff.rows.find(x=>x.recordType==="inventory")).toMatchObject({total:"0.15",costMinor:150,unitCostMinor:1000});
 expect(staff.costMinor).toBe(290);
 expect(demoEvidenceReport(run).reconciliation.rows.find(x=>x.name==="Demo olives")).toMatchObject({staffFood:"0.15",projected:"0.6"});
 expect(staff.rows.find(x=>x.recordType==="product")).toMatchObject({total:"1",unit:"portion",unitCostMinor:140});
});
test("week crosses new year, after-midnight belongs to its business date, invalid dates fail",()=>{
 expect(sundayWeekStart("2027-01-01")).toBe("2026-12-27");
 expect(shiftReportWeek("2026-12-27",1)).toBe("2027-01-03");
 expect(()=>sundayWeekStart("2026-02-30")).toThrow();
 expect(()=>weeklyStockReport(createDemoRun(),"unknown")).toThrow();
 const run=advanceDemo({...createDemoRun(),occurredAt:"2026-12-26T22:30:00Z"},"example-entries");
 expect(weeklyStockReport(run,"waste").capturedDates).toEqual(["2026-12-26"]);
});
test("unknown finished drink cost remains unavailable, cannot leak other report or real data",()=>{
 const run=add(example(),5,"waste","1","portion");
 expect(weeklyStockReport(run,"waste").costMinor).toBeNull();
 expect(weeklyStockReport(run,"staff-meal").costMinor).toBe(140);
 expect(()=>weeklyStockReport({...run,synthetic:false},"waste")).toThrow();
});

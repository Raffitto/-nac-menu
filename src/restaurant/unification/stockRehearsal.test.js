import {createDemoRun,advanceDemo,demoEvidenceReport} from "./demoEvidence";
import {stockDemoCatalog,recordStockDemoEntry} from "./stockRehearsal";
const find=(r,name)=>demoEvidenceReport(r).reconciliation.rows.find(x=>x.name===name);
const input=(r,index=0,over={})=>{const i=stockDemoCatalog(r)[index];return {itemId:i.id,recordType:i.recordType,department:i.department,type:"waste",quantity:"50",unit:"gram",reason:"Demo waste",sourceRow:"r1",batch:"AM",...over};};
test("order-only consumption stays separate from raw waste, prep transfer and portion shadow costs",()=>{
 let r=advanceDemo(advanceDemo(createDemoRun(),"accept"),"example-entries");
 const a=demoEvidenceReport(r);
 expect(a.stock[0].theoreticalEnd).toBe("0.8");
 expect(find(r,"Demo olives")).toMatchObject({salesUse:"0.2",waste:"0.05",projected:"0.75",variance:null});
 expect(find(r,"Demo cheese")).toMatchObject({transfer:"0.1",projected:"0.86"});
 expect(find(r,"Demo lemon juice")).toMatchObject({waste:"0.1",projected:"1.9"});
 expect(find(r,"Demo prepared syrup")).toMatchObject({transfer:"0.2",projected:"0.8"});
 expect(a.reconciliation).toMatchObject({wasteCostMinor:170,transferCostMinor:360,staffMealCostMinor:140,shadowRows:1});
 expect(advanceDemo(r,"example-entries")).toBe(r);
 r=advanceDemo(r,"cancel");
 expect(find(r,"Demo olives").projected).toBe("0.95");
 expect(demoEvidenceReport(r).actualStockWritten).toBe(false);
});
test("duplicate source, incompatible unit, wrong department/type and invalid values fail without changing run",()=>{
 const r=createDemoRun();
 const v=input(r);
 const next=recordStockDemoEntry(r,v);
 expect(()=>recordStockDemoEntry(next,{...v,sourceRow:" R1 "})).toThrow(/already recorded/);
 for(const override of [{quantity:"-1"},{quantity:"0"},{unit:"litre"},{unit:"bottle"},{department:"BAR"},{recordType:"product"},{sourceRow:""},{reason:""},{type:"transfer",destination:""}]) {
  expect(()=>recordStockDemoEntry(r,{...v,...override})).toThrow();
 }
 expect(advanceDemo(r,{type:"stock-entry",input:{...v,quantity:"NaN"}}).stockEntries).toHaveLength(0);
 expect(()=>recordStockDemoEntry({...r,synthetic:false},v)).toThrow();
});
test("finished product portion cannot transfer, fractional portion rejected, unknown bar recipe never zero",()=>{
 let r=createDemoRun();
 expect(()=>recordStockDemoEntry(r,input(r,2,{unit:"portion",quantity:"0.5"}))).toThrow();
 expect(()=>recordStockDemoEntry(r,input(r,2,{unit:"portion",quantity:"1",type:"transfer",destination:"Demo"}))).toThrow();
 r=recordStockDemoEntry(r,input(r,2,{unit:"portion",quantity:"1"}));
 expect(find(r,"Demo olives").projected).toBe("1");
 expect(demoEvidenceReport(r).reconciliation.entries[0]).toMatchObject({projectedOut:false,costMinor:140});
 r=recordStockDemoEntry(r,input(r,5,{unit:"portion",quantity:"1"}));
 expect(demoEvidenceReport(r).reconciliation.wasteCostMinor).toBeNull();
});
test("counts are explicitly simulated, variance invalidated when projection changes",()=>{
 let r=advanceDemo(createDemoRun(),"accept");
 const itemId=stockDemoCatalog(r)[0].id;
 r=advanceDemo(r,{type:"stock-count",input:{itemId,quantity:"0.7"}});
 expect(find(r,"Demo olives")).toMatchObject({count:"0.7",variance:"-0.1",varianceCostMinor:-100});
 r=advanceDemo(r,"replay");
 expect(find(r,"Demo olives").variance).toBe("-0.1");
 r=recordStockDemoEntry(r,input(r));
 expect(find(r,"Demo olives")).toMatchObject({projected:"0.75",variance:null,countState:"Stale — recount"});
 r=advanceDemo(r,{type:"stock-count",input:{itemId,quantity:"0"}});
 expect(find(r,"Demo olives").variance).toBe("-0.75");
 expect(demoEvidenceReport(createDemoRun("nac-demo-new")).reconciliation.entries).toHaveLength(0);
});
test("failed recipe cannot present a known BOH projected stock or variance",()=>{
 let r=createDemoRun();r={...r,recipe:{...r.recipe,approved:false}};
 r=advanceDemo(r,"accept");
 r=advanceDemo(r,{type:"stock-count",input:{itemId:stockDemoCatalog(r)[0].id,quantity:"1"}});
 expect(find(r,"Demo olives")).toMatchObject({projected:null,variance:null});
});

import React from "react";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import ExcelJS from "exceljs";
import WeeklyReportsView from "./WeeklyReportsView";
import {buildWeeklySnapshotFromSources,eachIsoDateInclusive} from "../services/weeklyReportingService";
const mockDownloads=[];
let mockSnapshot;
jest.mock("../services/weeklyReportingService",()=>{const actual=jest.requireActual("../services/weeklyReportingService");const at=new Date("2027-01-02T01:00:00+03:00");return {...actual,latestCompletedWeekEnding:()=>actual.latestCompletedWeekEnding(at),defaultDepartmentWeek:()=>actual.defaultDepartmentWeek(at)};});
jest.mock("../context/RbacContext",()=>({useRbac:()=>({profile:{authenticated:true,email:"synthetic@example.invalid",permissions:["view:reports","export:data"],allBranches:true,branchIds:["khobar"]}})}));
jest.mock("../hooks/useWeeklyReporting",()=>({__esModule:true,default:()=>({snapshot:mockSnapshot,loading:false,error:null,reload:()=>{}})}));
jest.mock("../services/phase1ExportService",()=>{const actual=jest.requireActual("../services/phase1ExportService");return {...actual,downloadPhase1Workbook:async(buffer,name)=>mockDownloads.push({buffer,name})};});
jest.mock("../print/PrintPreview",()=>({__esModule:true,default:({job,onClose})=><div data-testid="print-job"><pre>{JSON.stringify(job)}</pre><button onClick={onClose}>Close preview</button></div>}));
const records=[{date:"2026-12-20",item:"Seed Coffee",sku:"COFFEE",unit:"bottle",qty:1,reason:"synthetic",sheetKey:"bar_products_waste",movementKind:"waste"},
 {date:"2026-12-27",item:"Sample Tomato",sku:"RM-1",unit:"gram",qty:5,reason:"synthetic",sheetKey:"boh_raw_waste",movementKind:"waste"},
 {date:"2026-12-30",item:"Sample Tomato",sku:"RM-1",unit:"gram",qty:7,reason:"synthetic",sheetKey:"boh_raw_waste",movementKind:"waste"},
 {date:"2026-12-31",item:"Sample Tomato",sku:"RM-1",unit:"gram",qty:999,reason:"excluded",sheetKey:"boh_raw_waste",movementKind:"waste"},
 {date:"2026-12-30",item:"Sample Sprite",sku:"BAR-1",unit:"bottle",qty:3,reason:"synthetic",sheetKey:"bar_products_waste",movementKind:"waste"},
 {date:"2026-12-31",item:"Sample Sprite",sku:"BAR-1",unit:"bottle",qty:999,reason:"excluded",sheetKey:"bar_products_waste",movementKind:"waste"}];
async function reopen(buffer){const wb=new ExcelJS.Workbook();await wb.xlsx.load(buffer);return wb;}
test("actual Weekly Reports export controls use separate management and shifted department dates, suppress shifted mapped beverage",async()=>{
 mockDownloads.length=0;
 const base=buildWeeklySnapshotFromSources({branchId:"khobar",weekEnding:"2026-12-26",sources:{orders:eachIsoDateInclusive("2026-12-20","2026-12-26").map(date=>({branch_id:"khobar",source:"foodics",source_order_id:date,source_revision:"1",business_date:date,covers:2,net_sales:115,discount:0,status:"completed"})),orderItems:[{branch_id:"khobar",business_date:"2026-12-20",canonical_category:"coffee",net_amount:220,status:"completed"}]}});
 mockSnapshot={...base,v3Wastage:{ok:true,records,exceptions:[],pendingExcludedCount:0,unverifiedBlankStatusCount:0}};
 render(<WeeklyReportsView branchId="khobar"/>);
 await waitFor(()=>expect(screen.getByTestId("generate-both-workbooks")).toBeEnabled());
 fireEvent.click(screen.getByText("Additional departmental print packs"));
 fireEvent.click(screen.getByRole("button",{name:"Print Bar",exact:true}));
 let job=JSON.parse(screen.getByTestId("print-job").querySelector("pre").textContent);
 expect(job.context).toBe("2026-12-20 to 2026-12-26");
 const map=Object.fromEntries(job.sections[0].rows);
 expect(map.mappedBeverageExVatSubtotal).toMatch(/191.30/);
 expect(map.beverageStatus).toBe("partial");
 expect(map.beverageSalesMinor).toBe("Unavailable");
 fireEvent.click(screen.getByRole("button",{name:"Close preview"}));
 fireEvent.change(screen.getByTestId("dept-start-date"),{target:{value:"2026-12-27"}});
 fireEvent.change(screen.getByTestId("dept-end-date"),{target:{value:"2026-12-30"}});
 await waitFor(()=>expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("2026-12-27–2026-12-30"));
 fireEvent.click(screen.getByRole("button",{name:"Print Bar",exact:true}));
 job=JSON.parse(screen.getByTestId("print-job").querySelector("pre").textContent);
 expect(job.context).toBe("2026-12-27 to 2026-12-30");
 const shifted=Object.fromEntries(job.sections[0].rows);
 expect(shifted.mappedBeverageExVatSubtotal).toBe("Unavailable");
 expect(shifted.beverageCoverage).toMatch(/dates differ/);
 expect(shifted.beverageStatus).toBe("unavailable");
 fireEvent.click(screen.getByRole("button",{name:"Close preview"}));
 fireEvent.click(screen.getByTestId("generate-both-workbooks"));
 await waitFor(()=>expect(mockDownloads).toHaveLength(2),{timeout:15000});
 const [boh,bar]=await Promise.all(mockDownloads.map(x=>reopen(x.buffer)));
 const raw=boh.getWorksheet("BOH Raw Materials - Waste"),product=bar.getWorksheet("BAR Products-waste");
 expect(raw.getCell("E2").value).toBe("2026-12-27");expect(raw.getCell("H2").value).toBe("2026-12-30");expect(raw.getCell("I2").value).toBeNull();expect(raw.getCell("E3").value).toBe(5);expect(raw.getCell("H3").value).toBe(7);expect(raw.getCell("I3").value).toBeNull();expect(raw.getCell("D3").value.formula).toBe("SUM(E3:K3)");
 expect(product.getCell("D2").value).toBe("2026-12-27");expect(product.getCell("G2").value).toBe("2026-12-30");expect(product.getCell("H2").value).toBeNull();expect(product.getCell("G3").value).toBe(3);expect(product.getCell("H3").value).toBeNull();
 fireEvent.click(screen.getByTestId("generate-executive-weekly"));await waitFor(()=>expect(mockDownloads).toHaveLength(3),{timeout:15000});
 const management=await reopen(mockDownloads[2].buffer),dashboard=management.getWorksheet("Dashboard");
 expect(dashboard.getCell("C1").value).toBe("2026-12-20 to 2026-12-26");expect(dashboard.getCell("B4").value).toBe(700);
},30000);

import {createDemoRun,advanceDemo} from "../../restaurant/unification/demoEvidence";
import {buildWeeklyStockWorkbook,weeklyStockWorkbookSheets,weeklyStockPrintJob} from "./weeklyStockWorkbook";
const run=()=>advanceDemo(createDemoRun(),"example-entries");
test("three distinct print jobs each show weekly data and trace, not other reports",()=>{
 for(const type of ["waste","transfer","staff-meal"]){
  const job=weeklyStockPrintJob(run(),type);
  expect(job.landscape).toBe(true);
  expect(job.notice).toMatch(/SYNTHETIC ONLY/);
  expect(job.sections.map(x=>x.id)).toEqual(["summary","trace"]);
  expect(job.sections[0].rows.every(x=>x.length===job.sections[0].columns.length)).toBe(true);
 }
 expect(weeklyStockPrintJob(run(),"staff-meal").sections[0].rows).toHaveLength(1);
});
test("in-memory Excel files reopen with numeric quantities, blank non-covered day and isolated trace",async()=>{
 const loaded=await import("exceljs");const ExcelJS=loaded.default||loaded;
 for(const type of ["waste","transfer","staff-meal"]){
  const sheets=weeklyStockWorkbookSheets(run(),type);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(await buildWeeklyStockWorkbook(run(),type));
  expect(wb.worksheets.map(s=>s.name)).toEqual(sheets.map(s=>s.name));
  const sheet=wb.worksheets[0];
  expect(sheet.getCell("A1").value).toMatch(/SYNTHETIC/);
  expect(sheet.getCell("A2").value).toContain("partial recorded entries");
  expect(sheet.getCell("D5").value).toBeNull();
  expect(sheet.getCell("G5").value).toBeNull();
  expect(typeof sheet.getCell("K5").value).toBe("number");
  expect(typeof sheet.getCell("F5").value).toBe("number");
  expect(sheet.views[0].ySplit).toBe(4);
  expect(sheet.pageSetup.orientation).toBe("landscape");
  expect(wb.worksheets[1].getCell("F4").value).toMatch(/^nac-demo-/);
 }
});

import ExcelJS from "exceljs";
import { buildBarWeeklyWorkbook, buildBohWeeklyWorkbook, BAR_SHEET_NAMES, BOH_SHEET_NAMES } from "./phase1ExportService";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "./weeklyReportingService";
import {
  buildV3FixtureWorkbook,
  mapV3RecordsToJohnSheets,
  parseV3WastageWorkbook,
} from "./v3WastageWorkbookParser";

describe("v3WastageWorkbookParser", () => {
  test("parses DAILY ENTRY and joins blank Est. Cost SAR against ITEM MASTER and RECIPE MASTER", async () => {
    const buffer = await buildV3FixtureWorkbook();
    const parsed = await parseV3WastageWorkbook(buffer);
    expect(parsed.ok).toBe(true);
    expect(parsed.records).toHaveLength(5);

    const tomato = parsed.records.find((row) => row.item === "Tomato");
    expect(tomato.estCost).toBe(0.6);
    expect(tomato.sku).toBe("RM-1");
    expect(tomato.sheetKey).toBe("boh_raw_waste");

    const sauce = parsed.records.find((row) => row.item === "Sauce");
    expect(sauce.estCost).toBe(4.5);
    expect(sauce.sheetKey).toBe("boh_production_waste");

    const lime = parsed.records.find((row) => row.item === "Lime cordial");
    expect(lime.estCost).toBe(8);
    expect(lime.sheetKey).toBe("bar_production_transfer");

    const burger = parsed.records.find((row) => row.item === "Burger");
    expect(burger.estCost).toBe(18);
    expect(burger.sheetKey).toBe("boh_menu_waste");

    const staff = parsed.records.find((row) => row.item === "Staff rice");
    expect(staff.sheetKey).toBe("boh_staff_food");
  });

  test("feeds parsed v3 records into John's 6-sheet BOH and 5-sheet Bar workbooks", async () => {
    const parsed = await parseV3WastageWorkbook(await buildV3FixtureWorkbook());
    const weekDates = eachIsoDateInclusive("2026-12-20", "2026-12-26");
    const mapped = mapV3RecordsToJohnSheets(parsed.records, weekDates);
    expect(mapped.sheets.boh_raw_waste[0].days["2026-12-21"]).toBe(12);
    expect(mapped.sheets.bar_production_transfer[0].destinationsByDay["2026-12-23"]).toBe("Khobar Bar");

    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: weekDates.map((date) => ({
          source: "foodics",
          source_order_id: date,
          source_revision: "1",
          business_date: date,
          covers: 2,
          net_sales: 115,
          discount: 0,
          status: "completed",
        })),
        movements: [],
        recipes: [],
        ingredients: [],
        v3Wastage: parsed,
      },
    });

    expect(snapshot.stock.source).toBe("v3_wastage_workbook");
    expect(snapshot.stock.john.boh_raw_waste).toHaveLength(1);
    expect(snapshot.stock.john.boh_menu_waste).toHaveLength(1);
    expect(snapshot.stock.john.boh_staff_food).toHaveLength(1);

    const boh = await buildBohWeeklyWorkbook(snapshot);
    const bar = await buildBarWeeklyWorkbook(snapshot);
    const bohWb = new ExcelJS.Workbook();
    const barWb = new ExcelJS.Workbook();
    await bohWb.xlsx.load(boh);
    await barWb.xlsx.load(bar);
    expect(bohWb.worksheets.map((s) => s.name)).toEqual(BOH_SHEET_NAMES);
    expect(barWb.worksheets.map((s) => s.name)).toEqual(BAR_SHEET_NAMES);
    expect(bohWb.worksheets).toHaveLength(6);
    expect(barWb.worksheets).toHaveLength(5);

    const staffSheet = bohWb.getWorksheet("Staff Food");
    expect(staffSheet.getRow(2).getCell(4).value).toBe(3);
    expect(typeof staffSheet.getRow(2).getCell(4).value).toBe("number");
    const staffTotal = staffSheet.getRow(3).getCell(5).value;
    expect(staffTotal && staffTotal.formula).toMatch(/SUM\(E2:E2\)/);
    expect(snapshot.stock.john.boh_staff_food[0].qty).toBe(3);
    expect(snapshot.stock.john.boh_staff_food[0].unitPrice).toBe(3);
  });

  test("preserves per-gram unit cost instead of rounding 0.00289 SAR/Gm to zero", async () => {
    const loaded = await import("exceljs");
    const ExcelJSLib = loaded.default || loaded;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR"]);
    daily.addRow(["2026-12-21", "BOH", "Waste", "Onion Red", 100, "Gm", "spoilage", "Ali", "John", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["Onion Red", "Onion Red", "RM-ONION", "BOH", "Raw Materials", "Gm", 0.00289]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    const onion = parsed.records.find((row) => row.item === "Onion Red");
    expect(onion.unitCost).toBe(0.00289);
    expect(onion.estCost).toBe(0.289);
    const mapped = mapV3RecordsToJohnSheets(parsed.records, ["2026-12-21"]);
    expect(mapped.sheets.boh_raw_waste[0].unitPrice).toBe(0.00289);
    expect(mapped.sheets.boh_raw_waste[0].unitPrice).not.toBe(0);
  });

  test("does not let a later blank-cost ITEM MASTER row overwrite a priced duplicate Item Name", async () => {
    const loaded = await import("exceljs");
    const ExcelJSLib = loaded.default || loaded;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR"]);
    daily.addRow(["2026-12-21", "BOH", "Waste", "Potato", 50, "Gm", "spoilage", "Ali", "John", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["Potato", "Potato", "RM-POT", "BOH", "Raw Materials", "Gm", 0.00298]);
    items.addRow(["Potato peeled", "Potato", "RM-POT-2", "BOH", "Raw Materials", "Kg", ""]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    const potato = parsed.records.find((row) => row.item === "Potato");
    expect(potato.unitCost).toBe(0.00298);
    expect(potato.estCost).toBe(0.149);
    expect(potato.sku).toBe("RM-POT");
  });
});

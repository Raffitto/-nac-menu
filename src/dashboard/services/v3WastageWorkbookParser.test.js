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
    expect(staffSheet.getRow(1).getCell(4).value).toBe("Qty (kg/L)");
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

  test("matches Soda Water by unit and never falls back to an incompatible Pcs SKU", async () => {
    const ExcelJSLib = (await import("exceljs")).default;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR", "Status"]);
    daily.addRow(["2026-12-21", "BAR", "waste", "Soda Water", 640, "Ml", "spoilage", "Sara", "John", "", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["Soda Water", "Soda Water", "sk-2574", "BAR", "Raw Materials", "Pcs", 0.05787]);
    items.addRow(["Soda Water", "Soda Water", "sk-1158", "BAR", "Raw Materials", "Ml", ""]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    const soda = parsed.records[0];
    expect(soda.sku).toBe("sk-1158");
    expect(soda.unitCost).toBeNull();
    expect(soda.estCost).toBeNull();
  });

  test("converts White Sugar Gm against Kg cost and Beef Tenderloin Kg against Gm cost", async () => {
    const ExcelJSLib = (await import("exceljs")).default;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR"]);
    daily.addRow(["2026-12-22", "BOH", "Waste", "White Sugar", 326, "Gm", "spoilage", "Ali", "John", "", ""]);
    daily.addRow(["2026-12-23", "BOH", "Staff Food", "Beef Tenderloin", 3, "Kg", "", "Ali", "John", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["White Sugar", "White Sugar", "sk-sugar", "BOH", "Raw Materials", "Kg", 4]);
    items.addRow(["Beef Tenderloin", "Beef Tenderloin", "sk-0330", "BOH", "Raw Materials", "Gm", 0.071088]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    expect(parsed.records.find((row) => row.item === "White Sugar").estCost).toBe(1.304);
    expect(parsed.records.find((row) => row.item === "Beef Tenderloin").estCost).toBe(213.264);
    const mapped = mapV3RecordsToJohnSheets(parsed.records, ["2026-12-22", "2026-12-23"]);
    expect(mapped.sheets.boh_staff_food[0].qty).toBe(3);
    expect(mapped.sheets.boh_staff_food[0].unitPrice).toBe(71.088);
  });

  test("rejects incompatible Egg Gm to Pcs pricing and keeps cost blank", async () => {
    const ExcelJSLib = (await import("exceljs")).default;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR"]);
    daily.addRow(["2026-12-21", "BOH", "Waste", "Egg Fresh-Raw", 120, "Gm", "spoilage", "Ali", "John", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["Egg Fresh-Raw", "Egg Fresh-Raw", "sk-egg", "BOH", "Raw Materials", "Pcs", 0.45]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    expect(parsed.records[0].unitCost).toBeNull();
    expect(parsed.records[0].estCost).toBeNull();
    expect(parsed.exceptions.some((ex) => ex.reason === "incompatible_unit")).toBe(true);
  });

  test("excludes Pending status rows and keeps blank Status rows with honest counts", async () => {
    const ExcelJSLib = (await import("exceljs")).default;
    const workbook = new ExcelJSLib.Workbook();
    const daily = workbook.addWorksheet("DAILY ENTRY");
    daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR", "Status"]);
    daily.addRow(["2026-12-20", "BOH", "Waste", "Tomato", 1, "Gm", "spoilage", "Ali", "John", "", "", ""]);
    daily.addRow(["2026-12-21", "BOH", "Waste", "Tomato", 2, "Gm", "spoilage", "Ali", "John", "", "", "Pending"]);
    daily.addRow(["2026-12-22", "BOH", "staff food", "Tomato", 3, "Gm", "", "Ali", "John", "", "", ""]);
    const items = workbook.addWorksheet("ITEM MASTER");
    items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
    items.addRow(["Tomato", "Tomato", "RM-1", "BOH", "Raw Materials", "Gm", 0.05]);
    workbook.addWorksheet("RECIPE MASTER").addRow(["Product Name", "Ingredient Cost"]);
    const parsed = await parseV3WastageWorkbook(await workbook.xlsx.writeBuffer());
    expect(parsed.pendingExcludedCount).toBe(1);
    expect(parsed.unverifiedBlankStatusCount).toBe(2);
    expect(parsed.records).toHaveLength(2);
    const sliced = parsed.records.filter((row) => row.date >= "2026-12-21" && row.date <= "2026-12-26");
    expect(sliced).toHaveLength(1);
    expect(sliced[0].date).toBe("2026-12-22");
  });
});

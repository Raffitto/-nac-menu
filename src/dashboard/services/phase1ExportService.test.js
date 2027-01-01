import ExcelJS from "exceljs";
import { applyV3WastageToSnapshot, buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "./weeklyReportingService";
import {
  BAR_SHEET_NAMES,
  BOH_SHEET_NAMES,
  buildBarWeeklyWorkbook,
  buildBohWeeklyWorkbook,
  buildFinancePnlWorkbook,
  buildWeeklyManagementWorkbook,
  weeklyManagementPrintJob,
  departmentalPrintJob,
  financePnlPrintJob,
  bohWeeklyPrintJob,
  barWeeklyPrintJob,
  isJohnReportDateRange,
} from "./phase1ExportService";

function snapshot(movements = [], googleSnapshots = []) {
  return buildWeeklySnapshotFromSources({
    branchId: "khobar",
    weekEnding: "2026-12-26",
    sources: {
      orders: eachIsoDateInclusive("2026-12-20", "2026-12-26").map((date) => ({
        source: "foodics",
        source_order_id: date,
        source_revision: "1",
        business_date: date,
        covers: 2,
        net_sales: 50,
        discount: 1,
        status: "completed",
      })),
      movements,
      googleSnapshots,
      recipes: [],
      ingredients: [
        { id: "raw-1", canonical_name: "Tomato", human_code: "RM-1", inventory_classification: "food_ingredient", base_inventory_unit: "gram" },
        { id: "prep-1", canonical_name: "Sauce", human_code: "", inventory_classification: "preparation", base_inventory_unit: "millilitre" },
      ],
    },
  });
}

async function reopen(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

function formulaOf(cell) {
  const value = cell.value;
  if (value && typeof value === "object" && value.formula) return value.formula;
  return value;
}

describe("phase1ExportService", () => {
  test("roundtrips the Weekly Management workbook with four sheets and Unavailable cells", async () => {
    const buffer = await buildWeeklyManagementWorkbook(snapshot());
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Dashboard", "Data", "Source", "90 Days"]);
    const dashboard = workbook.getWorksheet("Dashboard");
    const budgetRow = dashboard.getSheetValues().flat().includes("Unavailable");
    expect(budgetRow).toBe(true);
  });

  test("roundtrips John's BOH workbook with exact sheets, merges, freeze panes, and formulas", async () => {
    const buffer = await buildBohWeeklyWorkbook(
      snapshot([
        {
          id: "m1",
          ingredient_id: "raw-1",
          movement_type: "disposal",
          original_quantity: 4,
          original_unit: "gram",
          business_date: "2026-12-21",
          metadata: { department: "BOH" },
        },
        {
          id: "m2",
          ingredient_id: "raw-1",
          movement_type: "staff_meal",
          original_quantity: 2,
          original_unit: "gram",
          unit_cost: 1.5,
          business_date: "2026-12-22",
          metadata: { department: "BOH" },
        },
      ]),
    );
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([...BOH_SHEET_NAMES]);

    const menu = workbook.getWorksheet("BOH Menu - WASTE");
    expect(menu.getCell("E1").value).toBe("DATE");
    expect(menu.getCell("A2").value).toBe("inventory_item_name");
    expect(menu.getCell("B2").value).toBe("inventory_item_sku");
    expect(menu.getCell("C2").value).toBe("Category");
    expect(menu.getCell("D2").value).toBe("Total Qty");
    expect(menu.getCell("E2").value).toBe("2026-12-20");
    expect(menu.getCell("K2").value).toBe("2026-12-26");
    expect(menu.getCell("L2").value).toBe("Reason");
    expect(menu.views[0]).toMatchObject({ state: "frozen", ySplit: 2 });

    const raw = workbook.getWorksheet("BOH Raw Materials - Waste");
    expect(raw.getCell("B2").value).toBe("SKU");
    expect(raw.getCell("C2").value).toBe("unit");
    expect(formulaOf(raw.getCell("D3"))).toBe("SUM(E3:K3)");
    expect(raw.getCell("F3").value).toBe(4);
    expect(raw.getCell("E3").value).toBeNull();

    const transfer = workbook.getWorksheet("BOH Production - Transfer");
    expect(transfer.getCell("E1").value).toBe("Date");
    expect(transfer.getCell("F2").value).toBe("Transfer to");
    expect(transfer.getCell("R2").value).toBe("Transfer to");

    const staff = workbook.getWorksheet("Staff Food");
    expect(staff.getRow(1).values.slice(1)).toEqual(["Item", "SKU", "Unit Price", "Qty (kg/L)", "Cost"]);
    expect(formulaOf(staff.getCell("E2"))).toBe('IF(D2="","",IF(C2="","",D2*C2))');
    expect(staff.getCell("A3").value).toBe("Known cost (partial)");
    expect(formulaOf(staff.getCell("E3"))).toBe("SUM(E2:E2)");
  });

  test("roundtrips John's Bar workbook with exact sheets, merges, freeze panes, and formulas", async () => {
    const buffer = await buildBarWeeklyWorkbook(
      snapshot([
        {
          id: "b1",
          ingredient_id: "prep-1",
          movement_type: "disposal",
          original_quantity: 1,
          original_unit: "Pcs",
          business_date: "2026-12-20",
          metadata: { department: "BAR", item_class: "finished" },
        },
      ]),
    );
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([...BAR_SHEET_NAMES]);

    const products = workbook.getWorksheet("BAR Products-waste");
    expect(products.getCell("D1").value).toBe("Date");
    expect(products.getCell("A2").value).toBe("Product Name");
    expect(products.getCell("B2").value).toBe("SKU");
    expect(products.getCell("C2").value).toBe("Total Qty");
    expect(products.getCell("D2").value).toBe("2026-12-20");
    expect(products.getCell("J2").value).toBe("2026-12-26");
    expect(products.getCell("K2").value).toBe("Reason");
    expect(formulaOf(products.getCell("C3"))).toBe("SUM(D3:J3)");
    expect(products.getCell("B3").value).toBe("");
    expect(products.views[0]).toMatchObject({ state: "frozen", ySplit: 2 });

    const production = workbook.getWorksheet("BAR Production-waste");
    expect(production.getCell("C2").value).toBe("ingredient_unit");
    expect(production.getCell("E1").value).toBe("Date");

    const rawWaste = workbook.getWorksheet("Raw Materials-waste");
    expect(rawWaste.getCell("E1").value).toBe("DATE");
    expect(rawWaste.getCell("B2").value).toBe("inventory_item_sku");

    const transfer = workbook.getWorksheet("Raw Materials-Transfer");
    expect(transfer.getCell("E1").value).toBe("DATE");
    expect(transfer.getCell("F2").value).toBe("Transfer to");
  });

  test("writes exact multi-day BOH and Bar cell values across Sunday-Saturday columns", async () => {
    const movements = [
      {
        id: "boh-raw-sun",
        ingredient_id: "raw-1",
        movement_type: "disposal",
        original_quantity: 5,
        original_unit: "gram",
        business_date: "2026-12-20",
        reason_code: "spoilage",
        metadata: { department: "BOH" },
      },
      {
        id: "boh-raw-sat",
        ingredient_id: "raw-1",
        movement_type: "disposal",
        original_quantity: 7,
        original_unit: "gram",
        business_date: "2026-12-26",
        reason_code: "spoilage",
        metadata: { department: "BOH" },
      },
      {
        id: "boh-prep-transfer",
        ingredient_id: "prep-1",
        movement_type: "transfer_out",
        original_quantity: 3,
        original_unit: "millilitre",
        business_date: "2026-12-22",
        metadata: { department: "BOH", destination: "Riyadh Kitchen" },
      },
      {
        id: "boh-staff",
        ingredient_id: "raw-1",
        movement_type: "staff_meal",
        original_quantity: 2,
        original_unit: "gram",
        unit_cost: 1.5,
        business_date: "2026-12-23",
        metadata: { department: "BOH" },
      },
      {
        id: "bar-product",
        ingredient_id: "prep-1",
        movement_type: "disposal",
        original_quantity: 4,
        original_unit: "Pcs",
        business_date: "2026-12-21",
        reason_code: "breakage",
        metadata: { department: "BAR", item_class: "finished" },
      },
      {
        id: "bar-raw-transfer",
        ingredient_id: "raw-1",
        movement_type: "transfer_out",
        original_quantity: 9,
        original_unit: "gram",
        business_date: "2026-12-24",
        metadata: { department: "BAR", destination: "Jeddah Bar" },
      },
    ];
    const snap = snapshot(movements);

    const boh = await reopen(await buildBohWeeklyWorkbook(snap));
    const raw = boh.getWorksheet("BOH Raw Materials - Waste");
    expect(raw.getCell("A3").value).toBe("Tomato");
    expect(raw.getCell("B3").value).toBe("RM-1");
    expect(raw.getCell("C3").value).toBe("gram");
    expect(formulaOf(raw.getCell("D3"))).toBe("SUM(E3:K3)");
    expect(raw.getCell("E3").value).toBe(5);
    expect(raw.getCell("F3").value).toBeNull();
    expect(raw.getCell("K3").value).toBe(7);
    expect(raw.getCell("L3").value).toBe("spoilage");

    const bohTransfer = boh.getWorksheet("BOH Production - Transfer");
    expect(bohTransfer.getCell("A3").value).toBe("Sauce");
    expect(bohTransfer.getCell("B3").value).toBe("");
    expect(bohTransfer.getCell("C3").value).toBe("millilitre");
    expect(formulaOf(bohTransfer.getCell("D3"))).toBe("SUM(E3:R3)");
    expect(bohTransfer.getCell("I3").value).toBe(3);
    expect(bohTransfer.getCell("J3").value).toBe("Riyadh Kitchen");
    expect(bohTransfer.getCell("E3").value).toBeNull();

    const staff = boh.getWorksheet("Staff Food");
    expect(staff.getCell("A2").value).toBe("Tomato");
    expect(staff.getCell("B2").value).toBe("RM-1");
    expect(staff.getCell("C2").value).toBe(1500);
    expect(staff.getCell("D2").value).toBe(0.002);
    expect(formulaOf(staff.getCell("E2"))).toBe('IF(D2="","",IF(C2="","",D2*C2))');
    expect(staff.getCell("A3").value).toBe("Known cost (partial)");
    expect(formulaOf(staff.getCell("E3"))).toBe("SUM(E2:E2)");

    const bar = await reopen(await buildBarWeeklyWorkbook(snap));
    const products = bar.getWorksheet("BAR Products-waste");
    expect(products.getCell("A3").value).toBe("Sauce");
    expect(products.getCell("B3").value).toBe("");
    expect(formulaOf(products.getCell("C3"))).toBe("SUM(D3:J3)");
    expect(products.getCell("E3").value).toBe(4);
    expect(products.getCell("D3").value).toBeNull();
    expect(products.getCell("K3").value).toBe("breakage");

    const barTransfer = bar.getWorksheet("Raw Materials-Transfer");
    expect(barTransfer.getCell("A3").value).toBe("Tomato");
    expect(barTransfer.getCell("B3").value).toBe("RM-1");
    expect(barTransfer.getCell("C3").value).toBe("gram");
    expect(formulaOf(barTransfer.getCell("D3"))).toBe("SUM(E3:R3)");
    expect(barTransfer.getCell("M3").value).toBe(9);
    expect(barTransfer.getCell("N3").value).toBe("Jeddah Bar");
  });

  test("roundtrips Finance P&L workbook with 128 official lines plus reconciliation", async () => {
    const buffer = await buildFinancePnlWorkbook(snapshot());
    const workbook = await reopen(buffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      "NAC-Khobar P&L (128 Lines)",
      "Reconciliation & Provenance",
    ]);
    const pnl = workbook.getWorksheet("NAC-Khobar P&L (128 Lines)");
    const labels = [];
    pnl.eachRow((row) => {
      if (typeof row.getCell(1).value === "number" && row.getCell(1).value >= 9 && row.getCell(1).value <= 136) {
        labels.push(row.getCell(2).value);
      }
    });
    expect(labels).toHaveLength(128);
    expect(labels[0]).toBe("Cash Sales");
    expect(labels[127]).toBe("Net Profit/(Loss)");
    expect(pnl.getSheetValues().flat()).toContain("Unavailable");
  });
});


test("management and reception exports show the verified dated public rating without presenting it as weekly additions", async () => {
  const data = snapshot([], [{ branch_id: "khobar", snapshot_date: "2026-12-24", rating: 4.5, review_count: 4501 }]);
  const workbook = await reopen(await buildWeeklyManagementWorkbook(data));
  const rows = workbook.getWorksheet("Dashboard").getSheetValues();
  expect(rows.some((row) => row[1] === "Google Rating (published)" && row[2] === 4.5 && row[3].includes("2026-12-24"))).toBe(true);
  expect(rows.some((row) => row[1] === "Total public Google reviews (not weekly additions)" && row[2] === 4501)).toBe(true);
  const print = weeklyManagementPrintJob(data).sections.find((section) => section.id === "google-reputation");
  expect(print.rows).toContainEqual(["Stored snapshot date", "2026-12-24"]);
  const reception = departmentalPrintJob(data, "reception").sections[0].rows;
  expect(reception).toContainEqual(["googleRating", "4.5"]);
  expect(reception).toContainEqual(["googleSnapshotDate", "2026-12-24"]);
});


test("non-Khobar finance exports label branch, period and the unapproved Khobar template correctly", async () => {
  const base = snapshot();
  const report = { ...base, branchId:"hettin", commercial:{...base.commercial, mtd:{netSalesMinor:60000,coverage:{label:"26/26 days"}}} };
  const workbook = await reopen(await buildFinancePnlWorkbook(report));
  const sheet = workbook.getWorksheet("P&L (Khobar template)");
  expect(sheet.getCell("A1").value).toMatch(/Hettin/i);
  expect(sheet.getCell("B2").value).toBe("2026-12-20 to 2026-12-26");
  expect(sheet.getCell("A4").value).toBe("Month-to-date net sales");
  expect(sheet.getCell("B4").value).toBe(600);
  const printed = financePnlPrintJob(report);
  expect(printed.context).toMatch(/2026-12-20 to 2026-12-26/);
  expect(printed.sections[0].rows.find((r) => r[0] === "Month-to-date net sales")[1]).toMatch(/600/);
});


const decemberPartialV3 = {ok:true,records:[
  {date:"2026-12-27",item:"Tomato",sku:"RM-1",unit:"gram",qty:5,reason:"spoilage",sheetKey:"boh_raw_waste",movementKind:"waste"},
  {date:"2026-12-30",item:"Tomato",sku:"RM-1",unit:"gram",qty:7,reason:"spoilage",sheetKey:"boh_raw_waste",movementKind:"waste"},
  {date:"2026-12-31",item:"Tomato",sku:"RM-1",unit:"gram",qty:999,reason:"excluded",sheetKey:"boh_raw_waste",movementKind:"waste"},
  {date:"2026-12-30",item:"Sprite",sku:"BAR-1",unit:"bottle",qty:3,reason:"breakage",sheetKey:"bar_products_waste",movementKind:"waste"},
  {date:"2026-12-31",item:"Sprite",sku:"BAR-1",unit:"bottle",qty:999,reason:"excluded",sheetKey:"bar_products_waste",movementKind:"waste"},
  {date:"2026-12-30",item:"Sauce",sku:"PR-1",unit:"ml",qty:2,transferLocation:"Aseel",sheetKey:"boh_production_transfer",movementKind:"transfer"},
  {date:"2026-12-30",item:"Mint",sku:"BAR-RM",unit:"gram",qty:9,transferLocation:"Supernova",sheetKey:"bar_raw_transfer",movementKind:"transfer"},
],exceptions:[]};

test("John Dec 27–30 partial reports preserve exact fixed headers, source unit, blank dates and totals; exclude Dec31", async () => {
  const snap=applyV3WastageToSnapshot(snapshot(),decemberPartialV3,{deptStartDate:"2026-12-27",deptEndDate:"2026-12-30"});
  const [boh,bar]=await Promise.all([buildBohWeeklyWorkbook(snap).then(reopen),buildBarWeeklyWorkbook(snap).then(reopen)]);
  expect(boh.worksheets.map(sheet=>sheet.name)).toEqual([...BOH_SHEET_NAMES]);
  expect(bar.worksheets.map(sheet=>sheet.name)).toEqual([...BAR_SHEET_NAMES]);
  const raw=boh.getWorksheet("BOH Raw Materials - Waste");
  expect(raw.getCell("C3").value).toBe("gram");
  expect(raw.getCell("E2").value).toBe("2026-12-27");
  expect(raw.getCell("H2").value).toBe("2026-12-30");
  expect(raw.getCell("I2").value).toBeNull();
  expect(raw.getCell("K2").value).toBeNull();
  expect(raw.getCell("L2").value).toBe("Reason");
  expect(raw.getCell("L3").value).toBe("spoilage");
  expect(raw.getCell("E3").value).toBe(5);
  expect(raw.getCell("H3").value).toBe(7);
  expect(raw.getCell("I3").value).toBeNull();
  expect(formulaOf(raw.getCell("D3"))).toBe("SUM(E3:K3)");
  const product=bar.getWorksheet("BAR Products-waste");
  expect(product.getCell("D2").value).toBe("2026-12-27");
  expect(product.getCell("G2").value).toBe("2026-12-30");
  expect(product.getCell("H2").value).toBeNull();
  expect(product.getCell("J2").value).toBeNull();
  expect(product.getCell("K2").value).toBe("Reason");
  expect(product.getCell("K3").value).toBe("breakage");
  expect(product.getCell("G3").value).toBe(3);
  expect(product.getCell("H3").value).toBeNull();
  expect(formulaOf(product.getCell("C3"))).toBe("SUM(D3:J3)");
  for(const [workbook,name,qty,dest] of [[boh,"BOH Production - Transfer",2,"Aseel"],[bar,"Raw Materials-Transfer",9,"Supernova"]]) {
    const transfer=workbook.getWorksheet(name);
    expect(transfer.getCell("K2").value).toBe("2026-12-30");
    expect(transfer.getCell("L2").value).toBe("Transfer to");
    expect(transfer.getCell("M2").value).toBeNull();
    expect(transfer.getCell("R2").value).toBeNull();
    expect(transfer.getCell("K3").value).toBe(qty);
    expect(transfer.getCell("L3").value).toBe(dest);
    expect(transfer.getCell("M3").value).toBeNull();
    expect(formulaOf(transfer.getCell("D3"))).toBe("SUM(E3:R3)");
  }
  expect(bohWeeklyPrintJob(snap).context).toContain("2026-12-27 to 2026-12-30");
  expect(barWeeklyPrintJob(snap).context).toContain("2026-12-27 to 2026-12-30");
  expect(departmentalPrintJob(snap,"boh").context).toBe("2026-12-27 to 2026-12-30");
});

test("six-day reports retain BOH unit and seven-day layout; eight-day and gapped ranges are rejected",async()=>{
  const six=applyV3WastageToSnapshot(snapshot(),decemberPartialV3,{deptStartDate:"2026-12-27",deptEndDate:"2027-01-01"});
  const sixBook=await reopen(await buildBohWeeklyWorkbook(six));
  expect(sixBook.getWorksheet("BOH Raw Materials - Waste").getCell("C3").value).toBe("gram");
  expect(sixBook.getWorksheet("BOH Raw Materials - Waste").getCell("K2").value).toBeNull();
  expect(sixBook.getWorksheet("BOH Raw Materials - Waste").getCell("L2").value).toBe("Reason");
  expect(isJohnReportDateRange("2026-12-27","2027-01-02")).toBe(true);
  expect(isJohnReportDateRange("2026-12-27","2027-01-03")).toBe(false);
  expect(isJohnReportDateRange("2026-02-30","2026-03-01")).toBe(false);
  const eight=applyV3WastageToSnapshot(snapshot(),decemberPartialV3,{deptStartDate:"2026-12-27",deptEndDate:"2027-01-03"});
  await expect(buildBohWeeklyWorkbook(eight)).rejects.toThrow("1–7 consecutive dates");
  await expect(buildBarWeeklyWorkbook(eight)).rejects.toThrow("1–7 consecutive dates");
  expect(()=>bohWeeklyPrintJob(eight)).toThrow("1–7 consecutive dates");
  const gapped={...six,stock:{...six.stock,days:["2026-12-27","2027-01-01"]}};
  await expect(buildBarWeeklyWorkbook(gapped)).rejects.toThrow("1–7 consecutive dates");
});

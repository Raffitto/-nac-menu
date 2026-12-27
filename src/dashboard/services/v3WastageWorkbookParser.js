/**
 * Read-only client-side parser for NAC_Khobar_Wastage_Control_System_v3.
 * Never writes inventory_movements or activates live stock.
 */

const DAILY_ENTRY_SHEET = "DAILY ENTRY";
const ITEM_MASTER_SHEET = "ITEM MASTER";
const RECIPE_MASTER_SHEET = "RECIPE MASTER";

function cellText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value.text) return String(value.text).trim();
    if (value.result !== undefined && value.result !== null) return String(value.result).trim();
    if (value.richText) return value.richText.map((part) => part.text).join("").trim();
  }
  return String(value).trim();
}

function cellNumber(value) {
  const text = cellText(value).replace(/,/g, "");
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function normalizeHeader(value) {
  return cellText(value).toLowerCase().replace(/\s+/g, " ");
}

function isoFromExcel(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = cellText(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const n = cellNumber(value);
  if (n !== null && n > 20000 && n < 80000) {
    const utc = new Date(Math.round((n - 25569) * 86400 * 1000));
    if (Number.isFinite(utc.getTime())) return utc.toISOString().slice(0, 10);
  }
  return null;
}

function headerIndex(row) {
  const map = {};
  row.eachCell({ includeEmpty: false }, (cell, col) => {
    const key = normalizeHeader(cell.value);
    if (key) map[key] = col;
  });
  return map;
}

function findHeaderRow(sheet, required) {
  const max = Math.min(sheet.rowCount || 20, 20);
  for (let r = 1; r <= max; r += 1) {
    const headers = headerIndex(sheet.getRow(r));
    if (required.every((name) => headers[name])) return { rowNumber: r, headers };
  }
  return null;
}

function readByHeaders(row, headers, names) {
  for (const name of names) {
    const col = headers[name];
    if (col) return row.getCell(col).value;
  }
  return null;
}

function normalizeKey(value) {
  return cellText(value).toLowerCase().replace(/\s+/g, " ");
}

function roundUnitCost(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100000) / 100000;
}

function rememberItemMaster(map, key, record) {
  if (!key) return;
  const existing = map.get(key);
  if (existing && existing.unitCost !== null && record.unitCost === null) return;
  if (existing && existing.unitCost !== null && record.unitCost !== null) return;
  map.set(key, record);
}

function lookupItemMaster(itemMaster, itemMasterByUnit, item, unit) {
  if (unit) {
    const unitHit = itemMasterByUnit.get(normalizeKey(item) + "|" + normalizeKey(unit));
    if (unitHit) return unitHit;
  }
  return itemMaster.get(normalizeKey(item)) || null;
}

function classifyItem({ department, type, item, unit, itemMaster, itemMasterByUnit, recipeMaster }) {
  const recipe = recipeMaster.get(normalizeKey(item));
  const master = lookupItemMaster(itemMaster, itemMasterByUnit, item, unit);
  const category = normalizeKey(master?.category || recipe?.category || "");
  const dept = String(department || master?.department || "").toUpperCase();
  const movement = normalizeKey(type);
  let itemClass = "raw";
  if (/production|prep|batch/.test(category)) itemClass = "production";
  else if (recipe || /\b(menu|products?|finished|plated)\b/.test(category)) itemClass = "finished";
  else if (master?.category) {
    if (/raw|ingredient|material/.test(category)) itemClass = "raw";
  }
  let movementKind = null;
  if (/staff/.test(movement)) movementKind = "staff_food";
  else if (/transfer/.test(movement)) movementKind = "transfer";
  else if (/waste|wastage|spoil/.test(movement)) movementKind = "waste";
  return {
    department: dept.includes("BAR") ? "BAR" : dept.includes("BOH") || dept.includes("KITCHEN") ? "BOH" : dept,
    itemClass,
    movementKind,
    sku: master?.sku || "",
    unit: master?.baseUnit || "",
    unitCost: roundUnitCost(master?.unitCost ?? recipe?.ingredientCost ?? null),
  };
}

export function johnSheetKey(department, itemClass, movementKind) {
  if (movementKind === "staff_food") return department === "BOH" ? "boh_staff_food" : null;
  if (department === "BOH" && movementKind === "waste" && itemClass === "finished") return "boh_menu_waste";
  if (department === "BOH" && movementKind === "waste" && itemClass === "production") return "boh_production_waste";
  if (department === "BOH" && movementKind === "waste" && itemClass === "raw") return "boh_raw_waste";
  if (department === "BOH" && movementKind === "transfer" && itemClass === "production") return "boh_production_transfer";
  if (department === "BOH" && movementKind === "transfer" && itemClass === "raw") return "boh_raw_transfer";
  if (department === "BAR" && movementKind === "waste" && itemClass === "finished") return "bar_products_waste";
  if (department === "BAR" && movementKind === "waste" && itemClass === "production") return "bar_production_waste";
  if (department === "BAR" && movementKind === "waste" && itemClass === "raw") return "bar_raw_waste";
  if (department === "BAR" && movementKind === "transfer" && itemClass === "production") return "bar_production_transfer";
  if (department === "BAR" && movementKind === "transfer" && itemClass === "raw") return "bar_raw_transfer";
  return null;
}

function emptyJohnSheets() {
  return {
    boh_menu_waste: [],
    boh_production_waste: [],
    boh_raw_waste: [],
    boh_production_transfer: [],
    boh_raw_transfer: [],
    boh_staff_food: [],
    bar_products_waste: [],
    bar_production_waste: [],
    bar_raw_waste: [],
    bar_production_transfer: [],
    bar_raw_transfer: [],
  };
}

export async function parseV3WastageWorkbook(buffer) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const daily = workbook.getWorksheet(DAILY_ENTRY_SHEET);
  const items = workbook.getWorksheet(ITEM_MASTER_SHEET);
  const recipes = workbook.getWorksheet(RECIPE_MASTER_SHEET);
  if (!daily) {
    return { ok: false, error: "Workbook is missing DAILY ENTRY.", records: [], itemMaster: [], recipeMaster: [] };
  }

  const itemMaster = new Map();
  const itemMasterByUnit = new Map();
  const itemRows = [];
  if (items) {
    const header = findHeaderRow(items, ["item name"]) || findHeaderRow(items, ["display item"]);
    if (header) {
      items.eachRow((row, rowNumber) => {
        if (rowNumber <= header.rowNumber) return;
        const displayItem = cellText(readByHeaders(row, header.headers, ["display item"]));
        const itemName = cellText(readByHeaders(row, header.headers, ["item name"]));
        const record = {
          displayItem,
          itemName,
          sku: cellText(readByHeaders(row, header.headers, ["sku"])),
          department: cellText(readByHeaders(row, header.headers, ["department"])),
          category: cellText(readByHeaders(row, header.headers, ["category"])),
          baseUnit: cellText(readByHeaders(row, header.headers, ["base unit"])),
          unitCost: cellNumber(readByHeaders(row, header.headers, ["unit cost"])),
        };
        if (!record.displayItem && !record.itemName) return;
        itemRows.push(record);
        if (record.displayItem) rememberItemMaster(itemMaster, normalizeKey(record.displayItem), record);
        if (record.itemName) rememberItemMaster(itemMaster, normalizeKey(record.itemName), record);
        if (record.baseUnit) {
          if (record.displayItem) {
            rememberItemMaster(itemMasterByUnit, normalizeKey(record.displayItem) + "|" + normalizeKey(record.baseUnit), record);
          }
          if (record.itemName) {
            rememberItemMaster(itemMasterByUnit, normalizeKey(record.itemName) + "|" + normalizeKey(record.baseUnit), record);
          }
        }
      });
    }
  }

  const recipeMaster = new Map();
  const recipeRows = [];
  if (recipes) {
    const header = findHeaderRow(recipes, ["product name"]);
    if (header) {
      recipes.eachRow((row, rowNumber) => {
        if (rowNumber <= header.rowNumber) return;
        const record = {
          productName: cellText(readByHeaders(row, header.headers, ["product name"])),
          ingredientCost: cellNumber(readByHeaders(row, header.headers, ["ingredient cost"])),
          category: cellText(readByHeaders(row, header.headers, ["category"])),
        };
        if (!record.productName) return;
        recipeRows.push(record);
        recipeMaster.set(normalizeKey(record.productName), record);
      });
    }
  }

  const dailyHeader = findHeaderRow(daily, ["date", "item"]);
  if (!dailyHeader) {
    return { ok: false, error: "DAILY ENTRY is missing Date/Item headers.", records: [], itemMaster: itemRows, recipeMaster: recipeRows };
  }

  const records = [];
  daily.eachRow((row, rowNumber) => {
    if (rowNumber <= dailyHeader.rowNumber) return;
    const item = cellText(readByHeaders(row, dailyHeader.headers, ["item"]));
    const date = isoFromExcel(readByHeaders(row, dailyHeader.headers, ["date"]));
    if (!item || !date) return;
    const department = cellText(readByHeaders(row, dailyHeader.headers, ["department"]));
    const type = cellText(readByHeaders(row, dailyHeader.headers, ["type"]));
    const qty = cellNumber(readByHeaders(row, dailyHeader.headers, ["qty"]));
    const unit = cellText(readByHeaders(row, dailyHeader.headers, ["unit"]));
    const reason = cellText(readByHeaders(row, dailyHeader.headers, ["reason (waste only)", "reason"]));
    const staff = cellText(readByHeaders(row, dailyHeader.headers, ["staff"]));
    const verifiedBy = cellText(readByHeaders(row, dailyHeader.headers, ["verified by"]));
    const transferLocation = cellText(readByHeaders(row, dailyHeader.headers, ["transfer location (if transfer)", "transfer location"]));
    let estCost = cellNumber(readByHeaders(row, dailyHeader.headers, ["est. cost sar", "est cost sar", "est. cost"]));
    const classified = classifyItem({ department, type, item, unit, itemMaster, itemMasterByUnit, recipeMaster });
    if (estCost === null && qty !== null && classified.unitCost !== null) {
      estCost = roundUnitCost(qty * classified.unitCost);
    }
    records.push({
      date,
      department: classified.department || department,
      type,
      item,
      qty,
      unit: unit || classified.unit,
      reason,
      staff,
      verifiedBy,
      transferLocation,
      estCost,
      unitCost: classified.unitCost,
      sku: classified.sku,
      itemClass: classified.itemClass,
      movementKind: classified.movementKind,
      sheetKey: johnSheetKey(classified.department, classified.itemClass, classified.movementKind),
      costJoined: estCost !== null,
    });
  });

  return {
    ok: true,
    error: null,
    records,
    itemMaster: itemRows,
    recipeMaster: recipeRows,
    sheetNames: workbook.worksheets.map((ws) => ws.name),
  };
}

export function mapV3RecordsToJohnSheets(records, weekDates = []) {
  const weekSet = new Set(weekDates);
  const sheets = emptyJohnSheets();
  const exceptions = [];
  const index = {};
  for (const key of Object.keys(sheets)) index[key] = new Map();

  for (const record of records || []) {
    if (weekSet.size && !weekSet.has(record.date)) continue;
    if (!record.sheetKey || !index[record.sheetKey]) {
        exceptions.push({ type: "unmapped_v3_row", item: record.item, department: record.department, movementType: record.type });
      continue;
    }
    const dest = record.movementKind === "transfer" ? record.transferLocation || "" : "";
    const key = [record.item, record.sku || "", record.unit || "", dest].join("|");
    if (!index[record.sheetKey].has(key)) {
      index[record.sheetKey].set(key, {
        item: record.item,
        sku: record.sku || "",
        unit: record.unit || "",
        reason: record.reason || "",
        destination: dest,
        unitPrice: record.unitCost != null
          ? roundUnitCost(record.unitCost)
          : record.estCost !== null && record.qty
            ? roundUnitCost(record.estCost / record.qty)
            : null,
        qty: 0,
        days: Object.fromEntries((weekDates || []).map((d) => [d, null])),
        destinationsByDay: Object.fromEntries((weekDates || []).map((d) => [d, ""])),
      });
    }
    const row = index[record.sheetKey].get(key);
    if (record.qty !== null) {
      row.days[record.date] = (row.days[record.date] || 0) + record.qty;
      row.qty = (row.qty || 0) + record.qty;
    }
    if (row.unitPrice == null && record.unitCost != null) {
      row.unitPrice = roundUnitCost(record.unitCost);
    }
    if (dest) row.destinationsByDay[record.date] = dest;
    if (record.reason) row.reason = record.reason;
  }

  for (const key of Object.keys(sheets)) {
    sheets[key] = Array.from(index[key].values());
  }
  return { sheets, exceptions };
}

export async function buildV3FixtureWorkbook() {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();

  const daily = workbook.addWorksheet(DAILY_ENTRY_SHEET);
  daily.addRow(["Date", "Department", "Type", "Item", "Qty", "Unit", "Reason (Waste only)", "Staff", "Verified By", "Transfer Location (if Transfer)", "Est. Cost SAR"]);
  daily.addRow(["2026-12-21", "BOH", "Waste", "Tomato", 12, "gram", "spoilage", "Ali", "John", "", ""]);
  daily.addRow(["2026-12-22", "BOH", "Waste", "Sauce", 2, "millilitre", "overproduction", "Ali", "John", "", 4.5]);
  daily.addRow(["2026-12-23", "BAR", "Transfer", "Lime cordial", 1, "litre", "", "Sara", "John", "Khobar Bar", ""]);
  daily.addRow(["2026-12-24", "BOH", "Staff Meal", "Staff rice", 3, "portion", "", "Ali", "John", "", ""]);
  daily.addRow(["2026-12-25", "BOH", "Waste", "Burger", 1, "each", "dropped", "Ali", "John", "", ""]);

  const items = workbook.addWorksheet(ITEM_MASTER_SHEET);
  items.addRow(["Display Item", "Item Name", "SKU", "Department", "Category", "Base Unit", "Unit Cost"]);
  items.addRow(["Tomato", "Tomato", "RM-1", "BOH", "Raw Materials", "gram", 0.05]);
  items.addRow(["Sauce", "Sauce", "PR-1", "BOH", "Production", "millilitre", 2.25]);
  items.addRow(["Lime cordial", "Lime cordial", "BR-1", "BAR", "Production", "litre", 8]);
  items.addRow(["Staff rice", "Staff rice", "SM-1", "BOH", "Staff Food", "portion", 3]);

  const recipes = workbook.addWorksheet(RECIPE_MASTER_SHEET);
  recipes.addRow(["Product Name", "Ingredient Cost"]);
  recipes.addRow(["Burger", 18]);

  return workbook.xlsx.writeBuffer();
}

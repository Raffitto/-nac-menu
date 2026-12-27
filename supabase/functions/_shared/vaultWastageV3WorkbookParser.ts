/**
 * Read-only Drive/Vault parser for NAC_Khobar_Wastage_Control_System_v3.
 * Port of the verified client parser. Never writes inventory_movements.
 */
// @ts-nocheck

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

export function normalizeUnit(value) {
  const unit = normalizeKey(value).replace(/\./g, "");
  if (["gm", "g", "gram", "grams"].includes(unit)) return "gm";
  if (["kg", "kilo", "kilogram", "kilograms"].includes(unit)) return "kg";
  if (["ml", "millilitre", "milliliter", "millilitres", "milliliters"].includes(unit)) return "ml";
  if (["l", "ltr", "lt", "litre", "liter", "litres", "liters"].includes(unit)) return "l";
  if (["pcs", "pc", "piece", "pieces", "each", "ea"].includes(unit)) return "pcs";
  if (["btl", "bottle", "bottles"].includes(unit)) return "btl";
  if (["order", "orders"].includes(unit)) return "order";
  return unit;
}

function compatibleUnits(unit) {
  const normalized = normalizeUnit(unit);
  if (normalized === "gm") return ["kg"];
  if (normalized === "kg") return ["gm"];
  if (normalized === "ml") return ["l"];
  if (normalized === "l") return ["ml"];
  return [];
}

export function unitsCompatible(fromUnit, toUnit) {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (!from || !to) return false;
  return from === to || compatibleUnits(from).includes(to);
}

export function convertQty(qty, fromUnit, toUnit) {
  const amount = Number(qty);
  if (!Number.isFinite(amount)) return null;
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (!from || !to || from === to) return amount;
  if (from === "kg" && to === "gm") return amount * 1000;
  if (from === "gm" && to === "kg") return amount / 1000;
  if (from === "l" && to === "ml") return amount * 1000;
  if (from === "ml" && to === "l") return amount / 1000;
  return null;
}

function isExcludedStatus(status) {
  const value = normalizeKey(status);
  return ["pending", "rejected", "voided", "void", "cancelled", "canceled"].includes(value);
}

function isMassOrVolumeUnit(unit) {
  const normalized = normalizeUnit(unit);
  return normalized === "gm" || normalized === "kg" || normalized === "ml" || normalized === "l";
}

function isFinishedPortionUnit(unit) {
  const normalized = normalizeUnit(unit);
  const raw = normalizeKey(unit);
  return normalized === "order" || normalized === "pcs" || raw === "portion" || raw === "portions";
}

function isProductionItem({ item, category, itemType }) {
  const name = String(item || "").trim();
  const typeText = normalizeKey(itemType || "");
  const categoryText = normalizeKey(category || "");
  if (/^nac-/i.test(name)) return true;
  return /production|prep|batch|sub-?recipe/.test(typeText) || /production|prep|batch|sub-?recipe/.test(categoryText);
}

function resolveClassifiedUnitCost({ incompatible, master, recipe, unit }) {
  if (incompatible) return null;
  if (master) return roundUnitCost(master.unitCost);
  if (isMassOrVolumeUnit(unit)) return null;
  if (isFinishedPortionUnit(unit)) return roundUnitCost(recipe?.ingredientCost ?? null);
  return null;
}

function roundUnitCost(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100000000) / 100000000;
}

function cellCost(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && !value.trim()) return null;
  return cellNumber(value);
}

function rememberItemMaster(map, key, record) {
  if (!key) return;
  const existing = map.get(key);
  if (existing && existing.unitCost !== null && record.unitCost === null) return;
  if (existing && existing.unitCost !== null && record.unitCost !== null) return;
  map.set(key, record);
}

function lookupItemMaster(itemMaster, itemMasterByUnit, item, unit) {
  const name = normalizeKey(item);
  const normalizedUnit = normalizeUnit(unit);
  if (normalizedUnit) {
    const exact = itemMasterByUnit.get(name + "|" + normalizedUnit);
    if (exact) return { master: exact, match: "exact" };
    for (const compat of compatibleUnits(normalizedUnit)) {
      const hit = itemMasterByUnit.get(name + "|" + compat);
      if (hit) return { master: hit, match: "compatible" };
    }
    const hasUnitRows = [...itemMasterByUnit.keys()].some((key) => key.startsWith(name + "|"));
    if (hasUnitRows) return { master: null, match: "incompatible" };
  }
  const nameHit = itemMaster.get(name) || null;
  if (nameHit && normalizedUnit && nameHit.baseUnit && !unitsCompatible(normalizedUnit, nameHit.baseUnit)) {
    return { master: null, match: "incompatible" };
  }
  return { master: nameHit, match: nameHit ? "name" : "none" };
}

function classifyItem({ department, type, item, unit, itemMaster, itemMasterByUnit, recipeMaster }) {
  const recipe = recipeMaster.get(normalizeKey(item));
  const lookup = lookupItemMaster(itemMaster, itemMasterByUnit, item, unit);
  const master = lookup.master;
  const category = master?.category || recipe?.category || "";
  const itemType = master?.itemType || "";
  const dept = String(department || master?.department || "").toUpperCase();
  const movement = normalizeKey(type);
  const resolvedDept = dept.includes("BAR") ? "BAR" : dept.includes("BOH") || dept.includes("KITCHEN") ? "BOH" : dept;
  const entryUnit = normalizeUnit(unit);
  const typeText = normalizeKey(itemType);
  let itemClass = "raw";
  if (isProductionItem({ item, category, itemType })) itemClass = "production";
  else if (
    resolvedDept === "BAR" &&
    (entryUnit === "order" || ((typeText === "product" || /\bproducts?\b/.test(normalizeKey(category))) && (entryUnit === "order" || entryUnit === "pcs")))
  ) {
    itemClass = "finished";
  } else if (isMassOrVolumeUnit(unit)) {
    itemClass = "raw";
  } else if (recipe || /\b(menu|products?|finished|plated)\b/.test(normalizeKey(category)) || typeText === "product") {
    itemClass = "finished";
  } else if (master?.category && /raw|ingredient|material/.test(normalizeKey(master.category))) {
    itemClass = "raw";
  }
  let movementKind = null;
  if (/staff/.test(movement)) movementKind = "staff_food";
  else if (/transfer/.test(movement)) movementKind = "transfer";
  else if (/waste|wastage|spoil/.test(movement)) movementKind = "waste";
  const incompatible = lookup.match === "incompatible";
  return {
    department: resolvedDept,
    itemClass,
    movementKind,
    sku: master?.sku || "",
    unit: master?.baseUnit || "",
    masterUnit: master?.baseUnit || "",
    unitCost: resolveClassifiedUnitCost({ incompatible, master, recipe, unit }),
    lookupMatch: lookup.match,
    incompatible,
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


function decodeXmlEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function colLettersToIndex(letters) {
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col;
}

function parseSharedStringsXml(xml) {
  const out = [];
  if (!xml) return out;
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml)) !== null) {
    const inner = m[1];
    let text = "";
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) {
      text += decodeXmlEntities(tm[1]);
    }
    out.push(text);
  }
  return out;
}

function parseSheetXmlToRows(xml, sharedStrings) {
  const rows = new Map();
  let maxRow = 0;
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rm;
  let autoRow = 0;
  while ((rm = rowRe.exec(xml)) !== null) {
    const rAttr = /\br="(\d+)"/.exec(rm[1]);
    const rowNum = rAttr ? Number(rAttr[1]) : autoRow + 1;
    autoRow = rowNum;
    if (rowNum > maxRow) maxRow = rowNum;
    const cells = new Map();
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let autoCol = 0;
    while ((cm = cellRe.exec(rm[2])) !== null) {
      const attrs = cm[1] || "";
      const body = cm[2] || "";
      const refM = /\br="([A-Z]+)\d+"/.exec(attrs);
      const col = refM ? colLettersToIndex(refM[1]) : autoCol + 1;
      autoCol = col;
      const tM = /\bt="([^"]+)"/.exec(attrs);
      const t = tM ? tM[1] : "";
      let val = null;
      if (t === "inlineStr") {
        let txt = "";
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body)) !== null) txt += decodeXmlEntities(tm[1]);
        val = txt;
      } else {
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        if (vM) {
          const raw = decodeXmlEntities(vM[1]);
          if (t === "s") val = sharedStrings[Number(raw)] ?? "";
          else if (t === "str" || t === "e") val = raw;
          else if (t === "b") val = raw === "1";
          else {
            const num = Number(raw);
            val = Number.isFinite(num) ? num : raw;
          }
        }
      }
      if (val !== null && val !== "") cells.set(col, val);
    }
    if (cells.size > 0) rows.set(rowNum, cells);
  }
  const makeRow = (rowNum) => {
    const cells = rows.get(rowNum) || new Map();
    return {
      eachCell(_opts, cb) {
        for (const [col, value] of cells.entries()) cb({ value }, col);
      },
      getCell(col) {
        return { value: cells.has(col) ? cells.get(col) : null };
      },
    };
  };
  return {
    rowCount: maxRow,
    getRow: makeRow,
    eachRow(cb) {
      for (const rowNum of rows.keys()) cb(makeRow(rowNum), rowNum);
    },
  };
}

async function loadMinimalXlsxWorkbook(buffer, targetNames) {
  const loaded = await import("npm:jszip@3.10.1");
  const JSZip = loaded.default || loaded;
  const zip = await JSZip.loadAsync(buffer);
  const wbXml = await zip.file("xl/workbook.xml")?.async("string");
  const relsXml = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!wbXml || !relsXml) throw new Error("Invalid xlsx: missing workbook.xml or rels");

  const relMap = new Map();
  const relRe = /<Relationship\b([^>]+)\/?>/g;
  let m;
  while ((m = relRe.exec(relsXml)) !== null) {
    const id = /\bId="([^"]+)"/.exec(m[1])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[1])?.[1];
    if (id && target) relMap.set(id, target.replace(/^\//, ""));
  }

  const targetSet = new Set(targetNames);
  const sheetPaths = new Map();
  const sheetRe = /<sheet\b([^>]+)\/?>/g;
  while ((m = sheetRe.exec(wbXml)) !== null) {
    const name = decodeXmlEntities(/\bname="([^"]+)"/.exec(m[1])?.[1] || "");
    const rId = /\br:id="([^"]+)"/.exec(m[1])?.[1];
    if (name && rId && targetSet.has(name)) {
      const t = relMap.get(rId);
      if (t) sheetPaths.set(name, t.startsWith("xl/") ? t : "xl/" + t.replace(/^\.\//, ""));
    }
  }

  const ssXml = await zip.file("xl/sharedStrings.xml")?.async("string");
  const sharedStrings = parseSharedStringsXml(ssXml || "");
  const sheets = new Map();
  for (const [name, path] of sheetPaths.entries()) {
    const xml = await zip.file(path)?.async("string");
    if (xml) sheets.set(name, parseSheetXmlToRows(xml, sharedStrings));
  }
  return { worksheets: [...sheets.keys()].map((name) => ({ name })), getWorksheet: (name) => sheets.get(name) || null };
}

export async function parseV3WastageWorkbookFromXlsxBuffer(buffer: ArrayBuffer | Uint8Array) {
  const workbook = await loadMinimalXlsxWorkbook(buffer, [DAILY_ENTRY_SHEET, ITEM_MASTER_SHEET, RECIPE_MASTER_SHEET]);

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
          itemType: cellText(readByHeaders(row, header.headers, ["item type", "type"])),
          baseUnit: cellText(readByHeaders(row, header.headers, ["base unit"])),
          unitCost: (() => {
            const raw = readByHeaders(row, header.headers, ["unit cost"]);
            if (raw === null || raw === undefined || raw === "") return null;
            return cellCost(raw);
          })(),
        };
        if (!record.displayItem && !record.itemName) return;
        itemRows.push(record);
        if (record.displayItem) rememberItemMaster(itemMaster, normalizeKey(record.displayItem), record);
        if (record.itemName) rememberItemMaster(itemMaster, normalizeKey(record.itemName), record);
        if (record.baseUnit) {
          const unitKey = normalizeUnit(record.baseUnit);
          if (record.displayItem) {
            rememberItemMaster(itemMasterByUnit, normalizeKey(record.displayItem) + "|" + unitKey, record);
          }
          if (record.itemName) {
            rememberItemMaster(itemMasterByUnit, normalizeKey(record.itemName) + "|" + unitKey, record);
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
  const exceptions = [];
  let pendingExcludedCount = 0;
  let unverifiedBlankStatusCount = 0;
  daily.eachRow((row, rowNumber) => {
    if (rowNumber <= dailyHeader.rowNumber) return;
    const item = cellText(readByHeaders(row, dailyHeader.headers, ["item"]));
    const date = isoFromExcel(readByHeaders(row, dailyHeader.headers, ["date"]));
    if (!item || !date) return;
    const status = cellText(readByHeaders(row, dailyHeader.headers, ["status"]));
    if (isExcludedStatus(status)) {
      pendingExcludedCount += 1;
      return;
    }
    if (!status) unverifiedBlankStatusCount += 1;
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
    if (classified.incompatible) {
      exceptions.push({
        type: "incompatible_unit",
        reason: "incompatible_unit",
        item,
        unit,
        date,
      });
      estCost = estCost === null ? null : estCost;
      if (cellNumber(readByHeaders(row, dailyHeader.headers, ["est. cost sar", "est cost sar", "est. cost"])) === null) {
        estCost = null;
      }
    } else if (estCost === null && qty !== null && classified.unitCost !== null) {
      const masterUnit = classified.masterUnit || unit;
      const convertedQty = convertQty(qty, unit || masterUnit, masterUnit || unit);
      if (convertedQty === null) {
        exceptions.push({ type: "incompatible_unit", reason: "incompatible_unit", item, unit, date });
        estCost = null;
      } else {
        estCost = roundUnitCost(convertedQty * classified.unitCost);
      }
    }
    records.push({
      date,
      department: classified.department || department,
      type,
      item,
      qty,
      unit: unit || classified.unit,
      masterUnit: classified.masterUnit || unit,
      reason,
      staff,
      verifiedBy,
      transferLocation,
      status: status || "",
      estCost: classified.incompatible && cellNumber(readByHeaders(row, dailyHeader.headers, ["est. cost sar", "est cost sar", "est. cost"])) === null ? null : estCost,
      unitCost: classified.unitCost,
      sku: classified.sku,
      itemClass: classified.itemClass,
      movementKind: classified.movementKind,
      sheetKey: johnSheetKey(classified.department, classified.itemClass, classified.movementKind),
      costJoined: estCost !== null,
      incompatibleUnit: classified.incompatible,
    });
  });

  const dates = records.map((row) => row.date).filter(Boolean).sort();
  return {
    ok: true,
    error: null,
    records,
    exceptions,
    pendingExcludedCount,
    unverifiedBlankStatusCount,
    itemMaster: itemRows,
    recipeMaster: recipeRows,
    sheetNames: workbook.worksheets.map((ws: { name: string }) => ws.name),
    parser: "parseV3WastageWorkbookFromXlsxBuffer",
    periodStart: dates[0] || null,
    periodEnd: dates[dates.length - 1] || null,
  };
}

export function sliceV3Records(records, startDate, endDate) {
  return (records || []).filter((record) => {
    if (startDate && record.date < startDate) return false;
    if (endDate && record.date > endDate) return false;
    return true;
  });
}

function staffFoodQtyAndPrice(record) {
  const unit = normalizeUnit(record.unit);
  const masterUnit = normalizeUnit(record.masterUnit || record.unit);
  let qty = record.qty;
  let unitPrice = record.unitCost;
  if (unit === "gm" || unit === "kg") {
    qty = unit === "gm" && record.qty != null ? record.qty / 1000 : record.qty;
    if (unitPrice != null && masterUnit === "gm") unitPrice = unitPrice * 1000;
  } else if (unit === "ml" || unit === "l") {
    qty = unit === "ml" && record.qty != null ? record.qty / 1000 : record.qty;
    if (unitPrice != null && masterUnit === "ml") unitPrice = unitPrice * 1000;
  }
  return { qty, unitPrice: unitPrice == null ? null : roundUnitCost(unitPrice) };
}

export function mapV3RecordsToJohnSheets(records, weekDates = []) {
  const weekSet = new Set(weekDates);
  const sheets = emptyJohnSheets();
  const exceptions = [];
  const index = {};
  for (const key of Object.keys(sheets)) index[key] = new Map();

  for (const record of records || []) {
    if (weekSet.size && !weekSet.has(record.date)) continue;
    if (record.incompatibleUnit) {
      exceptions.push({ type: "incompatible_unit", reason: "incompatible_unit", item: record.item, unit: record.unit, date: record.date });
    }
    if (!record.sheetKey || !index[record.sheetKey]) {
        exceptions.push({ type: "unmapped_v3_row", item: record.item, department: record.department, movementType: record.type });
      continue;
    }
    const dest = record.movementKind === "transfer" ? record.transferLocation || "" : "";
    const staffFood = record.sheetKey === "boh_staff_food" ? staffFoodQtyAndPrice(record) : null;
    const mappedQty = staffFood ? staffFood.qty : record.qty;
    const mappedUnitPrice = staffFood
      ? staffFood.unitPrice
      : record.unitCost != null
        ? roundUnitCost(record.unitCost)
        : record.estCost !== null && record.qty
          ? roundUnitCost(record.estCost / record.qty)
          : null;
    const key = [record.item, record.sku || "", record.unit || "", dest].join("|");
    if (!index[record.sheetKey].has(key)) {
      index[record.sheetKey].set(key, {
        item: record.item,
        sku: record.sku || "",
        unit: staffFood
          ? (normalizeUnit(record.unit) === "gm" || normalizeUnit(record.unit) === "kg" ? "Kg" : normalizeUnit(record.unit) === "ml" || normalizeUnit(record.unit) === "l" ? "L" : record.unit || "")
          : record.unit || "",
        reason: record.reason || "",
        destination: dest,
        unitPrice: mappedUnitPrice,
        qty: 0,
        days: Object.fromEntries((weekDates || []).map((d) => [d, null])),
        destinationsByDay: Object.fromEntries((weekDates || []).map((d) => [d, ""])),
      });
    }
    const row = index[record.sheetKey].get(key);
    if (mappedQty !== null) {
      row.days[record.date] = (row.days[record.date] || 0) + (staffFood ? mappedQty : record.qty);
      row.qty = (row.qty || 0) + mappedQty;
    }
    if (row.unitPrice == null && mappedUnitPrice != null) {
      row.unitPrice = mappedUnitPrice;
    }
    if (dest) row.destinationsByDay[record.date] = dest;
    if (record.reason) row.reason = record.reason;
  }

  for (const key of Object.keys(sheets)) {
    sheets[key] = Array.from(index[key].values());
  }
  return { sheets, exceptions };
}


export type WastageV3ParseResult = {
  ok: boolean;
  error: string | null;
  records: Array<Record<string, unknown>>;
  exceptions: Array<Record<string, unknown>>;
  pendingExcludedCount: number;
  unverifiedBlankStatusCount: number;
  itemMaster: Array<Record<string, unknown>>;
  recipeMaster: Array<Record<string, unknown>>;
  sheetNames?: string[];
  parser: string;
  periodStart: string | null;
  periodEnd: string | null;
};

export function validateWastageV3Parse(result: WastageV3ParseResult | null | undefined): boolean {
  return Boolean(result?.ok && Array.isArray(result.records));
}

export function wastageV3Period(records: Array<Record<string, unknown>> = []) {
  const dates = records.map((row) => String(row.date || "")).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return {
    periodStart: dates[0] || null,
    periodEnd: dates[dates.length - 1] || null,
  };
}

export function attachWastageV3FactContext(
  parsed: WastageV3ParseResult,
  fileRow: Record<string, unknown>,
  versionRowId: string | null,
  email: string,
) {
  const { periodStart, periodEnd } = wastageV3Period(parsed.records || []);
  const rows = (parsed.records || []).map((record, index) => ({
    file_id: fileRow.id,
    file_version_id: versionRowId,
    branch_id: fileRow.primary_branch_id,
    brand_wide: fileRow.brand_wide,
    department: fileRow.department,
    report_type: fileRow.report_type || "wastage_v3",
    sensitivity_level: fileRow.sensitivity_level,
    metric_key: "wastage_v3_daily_entry",
    metric_value: record.qty ?? null,
    dimensions: {
      record,
      pendingExcludedCount: parsed.pendingExcludedCount || 0,
      unverifiedBlankStatusCount: parsed.unverifiedBlankStatusCount || 0,
    },
    period_start: record.date || periodStart,
    period_end: record.date || periodEnd,
    grain: "daily",
    source_row_ref: `wastage-v3-row-${index + 1}`,
    confidence: 0.86,
    created_by: email,
  }));
  if (!rows.length && periodStart && periodEnd) {
    rows.push({
      file_id: fileRow.id,
      file_version_id: versionRowId,
      branch_id: fileRow.primary_branch_id,
      brand_wide: fileRow.brand_wide,
      department: fileRow.department,
      report_type: fileRow.report_type || "wastage_v3",
      sensitivity_level: fileRow.sensitivity_level,
      metric_key: "wastage_v3_empty",
      metric_value: 0,
      dimensions: {
        pendingExcludedCount: parsed.pendingExcludedCount || 0,
        unverifiedBlankStatusCount: parsed.unverifiedBlankStatusCount || 0,
      },
      period_start: periodStart,
      period_end: periodEnd,
      grain: "snapshot",
      source_row_ref: "wastage-v3-empty",
      confidence: 0.7,
      created_by: email,
    });
  }
  return rows;
}

export function wastageV3ParsedFromFacts(facts: Array<Record<string, unknown>> = []) {
  const records = [];
  let pendingExcludedCount = 0;
  let unverifiedBlankStatusCount = 0;
  for (const fact of facts) {
    const dimensions = (fact?.dimensions || {}) as Record<string, unknown>;
    if (dimensions.pendingExcludedCount != null) pendingExcludedCount = Number(dimensions.pendingExcludedCount) || 0;
    if (dimensions.unverifiedBlankStatusCount != null) unverifiedBlankStatusCount = Number(dimensions.unverifiedBlankStatusCount) || 0;
    const record = dimensions.record;
    if (record && typeof record === "object") records.push(record);
  }
  return {
    ok: records.length > 0,
    error: records.length ? null : "No wastage_v3 facts available.",
    records,
    exceptions: [],
    pendingExcludedCount,
    unverifiedBlankStatusCount,
    source: "vault_wastage_v3_facts",
  };
}

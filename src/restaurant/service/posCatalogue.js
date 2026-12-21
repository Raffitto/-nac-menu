import { fuzzyMatch } from "./fuzzyMatch";

function identityKey(line) {
  const name = String(line?.name || "").trim().toLowerCase().replace(/\s+/g, " ");
  const price = line?.price == null || !Number.isFinite(Number(line.price)) ? "unpriced" : Number(line.price).toFixed(2);
  const calories = line?.calories == null || line.calories === "" ? "same" : String(line.calories);
  return `${name}|${price}|${calories}`;
}

function canonicalScore(line) {
  const source = String(line?.itemId || "");
  const key = String(line?.catalogueKey || "");
  return (source && source === key ? 0 : 2) + (line?.orderable ? 0 : 1);
}

export function dedupeOrderableLines(lines = []) {
  const groups = new Map();
  lines.forEach((line) => {
    const key = identityKey(line);
    const current = groups.get(key);
    if (!current || canonicalScore(line) < canonicalScore(current.line)) {
      groups.set(key, { line, hidden: current ? current.hidden + 1 : 0 });
    } else {
      current.hidden += 1;
    }
  });
  return [...groups.values()].map((group) => ({ ...group.line, hiddenPlacements: group.hidden }));
}

export function catalogueAudit(lines = []) {
  const byName = new Map();
  lines.forEach((line) => {
    const name = String(line?.name || "").trim().toLowerCase();
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(line);
  });
  const ambiguous = [];
  byName.forEach((rows, name) => {
    const prices = new Set(rows.map((row) => row.price));
    const keys = new Set(rows.map((row) => row.catalogueKey || row.itemId));
    if (prices.size > 1 || (keys.size > 1 && prices.size === 1 && rows.some((row) => row.calories !== rows[0].calories))) {
      ambiguous.push({
        name,
        prices: [...prices],
        identities: [...keys],
        count: rows.length,
      });
    }
  });
  const unique = dedupeOrderableLines(lines);
  return {
    before: lines.length,
    after: unique.length,
    hiddenPlacements: lines.length - unique.length,
    ambiguous,
  };
}

export function presentLines(lines = [], { categoryId = "", sectionName = "", query = "", sort = "menu", dedupe = false } = {}) {
  const q = String(query || "").trim().toLowerCase();
  let rows = lines.filter((line) => {
    if (categoryId && String(line.categoryId || line.categoryName || "menu") !== categoryId) return false;
    if (sectionName && String(line.sectionName || "") !== sectionName) return false;
    if (!q) return true;
    return fuzzyMatch(line.name, q);
  });
  if (dedupe !== false) rows = dedupeOrderableLines(rows);
  const direction = sort === "za" ? -1 : 1;
  rows = [...rows].sort((left, right) => {
    if (sort === "menu") {
      const section = (Number(left.sectionSort) || 999) - (Number(right.sectionSort) || 999);
      if (section) return section;
    }
    return String(left.name || "").localeCompare(String(right.name || "")) * direction;
  });
  return rows;
}

export function sectionGroups(lines = []) {
  const groups = new Map();
  lines.forEach((line) => {
    const name = line.sectionName || "Menu";
    if (!groups.has(name)) groups.set(name, { name, sort: Number(line.sectionSort) || 999, lines: [] });
    groups.get(name).lines.push(line);
  });
  return [...groups.values()].sort((left, right) => left.sort - right.sort || left.name.localeCompare(right.name));
}

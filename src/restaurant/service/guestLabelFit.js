export function rectsOverlap(a, b, pad = 1) {
  if (!a || !b) return false;
  return a.left < b.right - pad
    && a.right > b.left + pad
    && a.top < b.bottom - pad
    && a.bottom > b.top + pad;
}

export function firstGuestName(name) {
  const text = String(name || "").trim();
  return text.split(/\s+/)[0] || text;
}

export function guestLabelHits(rect, ownTable, tables, keptLabels) {
  if (!rect || rect.width < 2 || rect.height < 2) return true;
  const hitsTable = tables.some((table) => table !== ownTable && rectsOverlap(rect, table.getBoundingClientRect()));
  const hitsLabel = keptLabels.some((label) => rectsOverlap(rect, label.getBoundingClientRect()));
  return hitsTable || hitsLabel;
}

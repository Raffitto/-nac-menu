export function rectsOverlap(a, b, pad = 0) {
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

export function shortGuestName(name) {
  const first = firstGuestName(name);
  return first.length > 4 ? first.slice(0, 4) : first;
}

export function shorterGuestName(name) {
  const first = firstGuestName(name);
  return first.length > 3 ? first.slice(0, 3) : first;
}

export function tinyGuestName(name) {
  const first = firstGuestName(name);
  return first.length > 2 ? first.slice(0, 2) : first;
}

export function guestLabelHits(rect, ownTable, tables, keptLabels, obstacles = []) {
  if (!rect || rect.width < 2 || rect.height < 2) return true;
  const hitsTable = tables.some((table) => table !== ownTable && rectsOverlap(rect, table.getBoundingClientRect()));
  const hitsLabel = keptLabels.some((label) => rectsOverlap(rect, label.getBoundingClientRect()));
  const hitsObstacle = obstacles.some((obstacle) => rectsOverlap(rect, obstacle.getBoundingClientRect()));
  const floor = ownTable?.closest?.(".kh-viewport")?.getBoundingClientRect();
  const offFloor = Boolean(floor) && (rect.left < floor.left + 1 || rect.right > floor.right - 1);
  return hitsTable || hitsLabel || hitsObstacle || offFloor;
}

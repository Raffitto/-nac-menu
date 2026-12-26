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

export function pointInPolygon(x, y, points = []) {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const current = points[index];
    const prior = points[previous];
    const crosses = (current.y > y) !== (prior.y > y)
      && x < ((prior.x - current.x) * (y - current.y)) / ((prior.y - current.y) || 1) + current.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function labelCrossesZone(rect, worldRect, zones = [], ownPoint = null) {
  if (!rect || !worldRect?.width || !worldRect?.height || !zones.length) return false;
  const toPoint = (clientX, clientY) => ({
    x: ((clientX - worldRect.left) / worldRect.width) * 100,
    y: ((clientY - worldRect.top) / worldRect.height) * 100,
  });
  const anchor = ownPoint || toPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
  const own = zones.find((zone) => pointInPolygon(anchor.x, anchor.y, zone.points));
  if (!own) return false;
  const corners = [
    [rect.left + 1, rect.top + 1],
    [rect.right - 1, rect.top + 1],
    [rect.left + 1, rect.bottom - 1],
    [rect.right - 1, rect.bottom - 1],
  ];
  return corners.some(([clientX, clientY]) => {
    const point = toPoint(clientX, clientY);
    if (pointInPolygon(point.x, point.y, own.points)) return false;
    return zones.some((zone) => zone !== own && pointInPolygon(point.x, point.y, zone.points));
  });
}

export function guestLabelHits(rect, ownTable, tables, keptLabels, obstacles = [], zones = [], worldRect = null) {
  if (!rect || rect.width < 2 || rect.height < 2) return true;
  const hitsTable = tables.some((table) => table !== ownTable && rectsOverlap(rect, table.getBoundingClientRect()));
  const hitsLabel = keptLabels.some((label) => rectsOverlap(rect, label.getBoundingClientRect()));
  const hitsObstacle = obstacles.some((obstacle) => rectsOverlap(rect, obstacle.getBoundingClientRect()));
  const floor = ownTable?.closest?.(".kh-viewport")?.getBoundingClientRect();
  const offFloor = Boolean(floor) && (rect.left < floor.left + 1 || rect.right > floor.right - 1);
  const tableBox = ownTable?.getBoundingClientRect?.();
  const ownPoint = tableBox && worldRect?.width
    ? {
      x: ((tableBox.left + tableBox.right) / 2 - worldRect.left) / worldRect.width * 100,
      y: ((tableBox.top + tableBox.bottom) / 2 - worldRect.top) / worldRect.height * 100,
    }
    : null;
  const crossesZone = labelCrossesZone(rect, worldRect, zones, ownPoint);
  return hitsTable || hitsLabel || hitsObstacle || offFloor || crossesZone;
}

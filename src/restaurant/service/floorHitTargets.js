/**
 * Separate interactive table targets from physical table positions.
 * The floor map stores every table at its true percentage position. Where two
 * targets would overlap on screen, the button is nudged to the nearest free spot
 * and a tether keeps it joined to the true position. Nothing here is persisted.
 */

export const WORLD_WIDTH = 760;
export const WORLD_HEIGHT = 980;
export const TARGET_MIN_WIDTH = 48;
export const TARGET_MIN_HEIGHT = 58;
export const TARGET_FALLBACK = 58;
export const TARGET_GAP = 4;

export function tableFootprint(table) {
  const w = Number(table?.w);
  const h = Number(table?.h);
  return {
    w: Number.isFinite(w) && w > 0 ? Math.max(TARGET_MIN_WIDTH, w * 10) : TARGET_FALLBACK,
    h: Number.isFinite(h) && h > 0 ? Math.max(TARGET_MIN_HEIGHT, h * 10) : TARGET_FALLBACK,
  };
}

/** Axis-aligned extent of the rotated button, which is what the browser reports. */
export function tableExtent(table) {
  const { w, h } = tableFootprint(table);
  const turn = ((Number(table?.rotation) || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  return { w: w * cos + h * sin, h: w * sin + h * cos };
}

export function tableKey(table) {
  return String(table?.id || table?.label);
}

function overlaps(a, b, gap) {
  return Math.abs(a.x - b.x) < a.hw + b.hw + gap && Math.abs(a.y - b.y) < a.hh + b.hh + gap;
}

function clamp(item, gap) {
  item.x = Math.min(WORLD_WIDTH - item.hw - gap / 2, Math.max(item.hw + gap / 2, item.x));
  item.y = Math.min(WORLD_HEIGHT - item.hh - gap / 2, Math.max(item.hh + gap / 2, item.y));
}

function nearestFree(item, items, gap) {
  const step = 4;
  for (let ring = 1; ring < 400; ring += 1) {
    let best = null;
    for (let ix = -ring; ix <= ring; ix += 1) {
      for (let iy = -ring; iy <= ring; iy += 1) {
        if (Math.max(Math.abs(ix), Math.abs(iy)) !== ring) continue;
        const probe = { ...item, x: item.ax + ix * step, y: item.ay + iy * step };
        clamp(probe, gap);
        if (items.some((other) => other !== item && overlaps(probe, other, gap))) continue;
        const cost = (probe.x - item.ax) ** 2 + (probe.y - item.ay) ** 2;
        if (!best || cost < best.cost) best = { x: probe.x, y: probe.y, cost };
      }
    }
    if (best) {
      item.x = best.x;
      item.y = best.y;
      return;
    }
  }
}

/**
 * Returns a Map from table key to its drawn centre in world pixels.
 * `anchor` is the true position. `displaced` is true when the button had to move.
 */
export function separateTableTargets(tables, { gap = TARGET_GAP, passes = 240 } = {}) {
  const items = (tables || [])
    .filter((table) => Number.isFinite(Number(table?.x)) && Number.isFinite(Number(table?.y)))
    .map((table) => {
      const extent = tableExtent(table);
      const ax = (Number(table.x) / 100) * WORLD_WIDTH;
      const ay = (Number(table.y) / 100) * WORLD_HEIGHT;
      return { key: tableKey(table), ax, ay, x: ax, y: ay, hw: extent.w / 2, hh: extent.h / 2 };
    })
    .sort((a, b) => a.ay - b.ay || a.ax - b.ax || a.key.localeCompare(b.key));

  for (let pass = 0; pass < passes; pass += 1) {
    let moved = false;
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (!overlaps(a, b, gap)) continue;
        const px = a.hw + b.hw + gap - Math.abs(a.x - b.x);
        const py = a.hh + b.hh + gap - Math.abs(a.y - b.y);
        const horizontal = px <= py;
        const sign = horizontal
          ? (a.x === b.x ? (a.ax <= b.ax ? 1 : -1) : Math.sign(b.x - a.x))
          : (a.y === b.y ? (a.ay <= b.ay ? 1 : -1) : Math.sign(b.y - a.y));
        const push = (horizontal ? px : py) / 2 + 0.01;
        if (horizontal) {
          a.x -= sign * push;
          b.x += sign * push;
        } else {
          a.y -= sign * push;
          b.y += sign * push;
        }
        clamp(a, gap);
        clamp(b, gap);
        moved = true;
      }
    }
    if (!moved) break;
    items.forEach((item) => {
      const sx = item.x + (item.ax - item.x) * 0.08;
      const sy = item.y + (item.ay - item.y) * 0.08;
      const probe = { ...item, x: sx, y: sy };
      if (!items.some((other) => other !== item && overlaps(probe, other, gap))) {
        item.x = sx;
        item.y = sy;
      }
    });
  }

  for (let round = 0; round < 4; round += 1) {
    const crowded = items.filter((item) => items.some((other) => other !== item && overlaps(item, other, gap)));
    if (!crowded.length) break;
    crowded.forEach((item) => nearestFree(item, items, gap));
  }

  const result = new Map();
  items.forEach((item) => {
    const shift = Math.hypot(item.x - item.ax, item.y - item.ay);
    result.set(item.key, {
      x: item.x,
      y: item.y,
      anchorX: item.ax,
      anchorY: item.ay,
      displaced: shift > 1,
      shift,
    });
  });
  return result;
}

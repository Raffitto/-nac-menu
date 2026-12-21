/** Layout geometry only. Table ids, sessions, and capacities are not copied or inferred. */

function clamp(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(98, Math.max(1, Math.round(number * 10) / 10));
}

export function emptyOutline(id = "outline-main") {
  return { id, closed: false, points: [] };
}

export function addOutlinePoint(outline, point) {
  const base = outline?.points ? outline : emptyOutline(outline?.id);
  return {
    ...base,
    closed: false,
    points: [...base.points, { x: clamp(point?.x), y: clamp(point?.y) }],
  };
}

export function closeOutline(outline) {
  if ((outline?.points || []).length < 3) return { ok: false, reason: "outline_needs_three_points", outline };
  return { ok: true, outline: { ...outline, closed: true } };
}

export function moveOutlinePoint(outline, index, point) {
  const points = (outline?.points || []).map((row, rowIndex) => (
    rowIndex === index ? { x: clamp(point?.x), y: clamp(point?.y) } : row
  ));
  return { ...outline, points };
}

export function removeOutlinePoint(outline, index) {
  const points = (outline?.points || []).filter((_, rowIndex) => rowIndex !== index);
  return { ...outline, closed: points.length >= 3 ? outline.closed : false, points };
}

function selected(tables, ids) {
  const wanted = new Set(ids || []);
  return (tables || []).filter((table) => wanted.has(table.id) && !table.locked && !table.removed);
}

export function moveTables(tables, ids, dx, dy) {
  const chosen = new Set(selected(tables, ids).map((table) => table.id));
  return (tables || []).map((table) => (
    chosen.has(table.id)
      ? { ...table, x: clamp(Number(table.x) + Number(dx || 0)), y: clamp(Number(table.y) + Number(dy || 0)) }
      : table
  ));
}

export function alignTablesTo(tables, ids, edge) {
  const chosen = selected(tables, ids);
  if (chosen.length < 2) return { ok: false, reason: "align_needs_two_tables", tables };
  const left = Math.min(...chosen.map((table) => Number(table.x)));
  const right = Math.max(...chosen.map((table) => Number(table.x) + Number(table.w || 0)));
  const top = Math.min(...chosen.map((table) => Number(table.y)));
  const bottom = Math.max(...chosen.map((table) => Number(table.y) + Number(table.h || 0)));
  const centerX = chosen.reduce((sum, table) => sum + Number(table.x) + Number(table.w || 0) / 2, 0) / chosen.length;
  const centerY = chosen.reduce((sum, table) => sum + Number(table.y) + Number(table.h || 0) / 2, 0) / chosen.length;
  const idsChosen = new Set(chosen.map((table) => table.id));
  const next = (tables || []).map((table) => {
    if (!idsChosen.has(table.id)) return table;
    if (edge === "left") return { ...table, x: left };
    if (edge === "right") return { ...table, x: clamp(right - Number(table.w || 0)) };
    if (edge === "top") return { ...table, y: top };
    if (edge === "bottom") return { ...table, y: clamp(bottom - Number(table.h || 0)) };
    if (edge === "center") return { ...table, x: clamp(centerX - Number(table.w || 0) / 2), y: clamp(centerY - Number(table.h || 0) / 2) };
    return table;
  });
  return { ok: true, tables: next };
}

export function distributeTables(tables, ids, axis = "horizontal") {
  const chosen = selected(tables, ids).slice().sort((left, right) => (
    axis === "vertical" ? Number(left.y) - Number(right.y) : Number(left.x) - Number(right.x)
  ));
  if (chosen.length < 3) return { ok: false, reason: "distribute_needs_three_tables", tables };
  const first = chosen[0];
  const last = chosen[chosen.length - 1];
  const start = axis === "vertical" ? Number(first.y) : Number(first.x);
  const end = axis === "vertical" ? Number(last.y) : Number(last.x);
  const step = (end - start) / (chosen.length - 1);
  const placed = new Map(chosen.map((table, index) => [table.id, start + step * index]));
  const next = (tables || []).map((table) => {
    if (!placed.has(table.id) || table.id === first.id || table.id === last.id) return table;
    return axis === "vertical"
      ? { ...table, y: clamp(placed.get(table.id)) }
      : { ...table, x: clamp(placed.get(table.id)) };
  });
  return { ok: true, tables: next };
}

export function arrangeTables(tables, ids, { columns = 4, gapX = 8, gapY = 8, originX = 8, originY = 12 } = {}) {
  const chosen = selected(tables, ids);
  if (!chosen.length) return { ok: false, reason: "arrange_needs_tables", tables };
  const width = Math.max(1, Number(columns) || 1);
  const placed = new Map(chosen.map((table, index) => {
    const column = index % width;
    const row = Math.floor(index / width);
    return [table.id, { x: clamp(originX + column * gapX), y: clamp(originY + row * gapY) }];
  }));
  return {
    ok: true,
    tables: (tables || []).map((table) => (placed.has(table.id) ? { ...table, ...placed.get(table.id) } : table)),
  };
}

export function rotateTables(tables, ids, degrees = 90) {
  const chosen = new Set(selected(tables, ids).map((table) => table.id));
  return (tables || []).map((table) => (
    chosen.has(table.id)
      ? { ...table, rotation: ((Number(table.rotation) || 0) + Number(degrees || 0)) % 360 }
      : table
  ));
}

export function zonesFromPlan(zones = []) {
  return (zones || []).map((zone) => {
    const label = Number.isFinite(Number(zone.labelX)) && Number.isFinite(Number(zone.labelY))
      ? { labelX: clamp(zone.labelX), labelY: clamp(zone.labelY) }
      : {};
    if (Array.isArray(zone.points)) {
      return {
        id: zone.id,
        name: zone.name || zone.label || "Zone",
        points: zone.points.map((point) => ({ x: clamp(point.x), y: clamp(point.y) })),
        ...label,
      };
    }
    const points = String(zone.points || "").trim().split(/\s+/).filter(Boolean).map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      return { x: clamp(x), y: clamp(y) };
    });
    return { id: zone.id, name: zone.name || "Zone", points, ...label };
  }).filter((zone) => zone.points.length >= 3);
}

function sameCorner(left, right) {
  return Math.abs(Number(left?.x) - Number(right?.x)) < 0.8 && Math.abs(Number(left?.y) - Number(right?.y)) < 0.8;
}

export function moveZoneVertex(zones, zoneId, index, point) {
  const zone = (zones || []).find((row) => row.id === zoneId);
  const origin = zone?.points?.[index];
  if (!origin) return zones || [];
  const next = { x: clamp(point?.x), y: clamp(point?.y) };
  return (zones || []).map((row) => ({
    ...row,
    points: row.points.map((vertex, vertexIndex) => {
      const selected = row.id === zoneId && vertexIndex === index;
      if (selected || sameCorner(vertex, origin)) return next;
      return vertex;
    }),
  }));
}

export function moveZoneSegment(zones, zoneId, index, dx, dy) {
  const zone = (zones || []).find((row) => row.id === zoneId);
  if (!zone) return zones || [];
  const nextIndex = (index + 1) % zone.points.length;
  const start = zone.points[index];
  const end = zone.points[nextIndex];
  return (zones || []).map((row) => ({
    ...row,
    points: row.points.map((vertex) => {
      if (sameCorner(vertex, start) || sameCorner(vertex, end)) {
        return { x: clamp(Number(vertex.x) + Number(dx || 0)), y: clamp(Number(vertex.y) + Number(dy || 0)) };
      }
      return vertex;
    }),
  }));
}

export function moveZone(zones, zoneId, dx, dy) {
  return (zones || []).map((row) => (
    row.id !== zoneId ? row : {
      ...row,
      points: row.points.map((vertex) => ({
        x: clamp(Number(vertex.x) + Number(dx || 0)),
        y: clamp(Number(vertex.y) + Number(dy || 0)),
      })),
    }
  ));
}

export function insertZoneVertex(zones, zoneId, index) {
  return (zones || []).map((row) => {
    if (row.id !== zoneId) return row;
    const nextIndex = (index + 1) % row.points.length;
    const start = row.points[index];
    const end = row.points[nextIndex];
    const point = { x: clamp((Number(start.x) + Number(end.x)) / 2), y: clamp((Number(start.y) + Number(end.y)) / 2) };
    const points = row.points.slice();
    points.splice(index + 1, 0, point);
    return { ...row, points };
  });
}

export function deleteZoneVertex(zones, zoneId, index) {
  const zone = (zones || []).find((row) => row.id === zoneId);
  if (!zone) return { ok: false, reason: "zone_not_found", zones };
  if (zone.points.length <= 3) return { ok: false, reason: "outline_needs_three_points", zones };
  return {
    ok: true,
    zones: zones.map((row) => (
      row.id !== zoneId ? row : { ...row, points: row.points.filter((_, vertexIndex) => vertexIndex !== index) }
    )),
  };
}

export function localReference(patch = {}) {
  return {
    hidden: false,
    opacity: 0.4,
    x: 4,
    y: 4,
    scale: 1,
    rotation: 0,
    locked: false,
    note: "Local reference image. Not an architectural measurement.",
    ...patch,
  };
}

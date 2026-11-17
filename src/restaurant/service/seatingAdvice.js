/**
 * Suggest open tables whose verified or operational capacity fits a party.
 * Unverified seat counts are never treated as a fit.
 * A recommendation is not a guaranteed hold or release time.
 */

function knownCapacity(table) {
  if (!table) return null;
  if (table.capacity !== "verified" && table.capacity !== "operational") return null;
  if (!Number.isFinite(table.minSeats) || !Number.isFinite(table.maxSeats)) return null;
  return { min: table.minSeats, max: table.maxSeats, kind: table.capacity };
}

export function reservationWindow(row) {
  const start = Date.parse(row?.startsAt || row?.startAt || `${row?.date || ""}T${row?.time || "00:00"}`);
  if (!Number.isFinite(start)) return null;
  const minutes = Number(row.durationMinutes || row.duration || 90);
  const duration = Number.isFinite(minutes) && minutes > 0 ? minutes : 90;
  return { start, end: start + duration * 60 * 1000 };
}

export function windowsOverlap(left, right) {
  if (!left || !right) return false;
  return left.start < right.end && right.start < left.end;
}

/** Display tone for an open table. Occupied, combined, cleaning, and blocked keep their own status color. */
export function floorPhase(table, reservations = [], at = Date.now()) {
  if (!table || table.status !== "open") return "";
  const rows = reservations.filter((row) => row.tableId === table.id || (Array.isArray(row.tableIds) && row.tableIds.includes(table.id)));
  if (rows.some((row) => row.status === "arrived")) return "arrived";
  const moment = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(moment)) return "";
  const reserved = rows.some((row) => {
    if (row.status !== "booked") return false;
    const window = reservationWindow(row);
    return Boolean(window && moment >= window.start && moment < window.end);
  });
  return reserved ? "reserved" : "";
}

/** True when a future/active reservation holds this table for an overlapping interval. */
export function tableHeldForInterval({ tableId, reservations = [], at = null, durationMinutes = 90 } = {}) {
  if (!tableId) return false;
  const probeStart = at == null ? Date.now() : (typeof at === "number" ? at : Date.parse(at));
  if (!Number.isFinite(probeStart)) return false;
  const probe = {
    start: probeStart,
    end: probeStart + (Number(durationMinutes) > 0 ? Number(durationMinutes) : 90) * 60 * 1000,
  };
  return reservations.some((row) => {
    if (!["booked", "arrived", "seated"].includes(row.status)) return false;
    if (row.tableId !== tableId && !(Array.isArray(row.tableIds) && row.tableIds.includes(tableId))) return false;
    const window = reservationWindow(row);
    if (!window) {
      // No clocked interval — treat seated/arrived as a hard hold; booked without time is not a permanent occupy.
      return row.status === "seated" || row.status === "arrived";
    }
    return windowsOverlap(probe, window);
  });
}

export function recommendTables({
  tables = [],
  reservations = [],
  partySize,
  section = null,
  at = null,
  durationMinutes = 90,
} = {}) {
  const party = Number(partySize);
  if (!Number.isFinite(party) || party < 1) {
    return { ok: false, reason: "party_size_required", recommendations: [], skippedUnverified: 0, writes: 0 };
  }
  const recommendations = [];
  let skippedUnverified = 0;
  tables.forEach((table) => {
    if (!table || table.removed || table.active === false) return;
    if (section && table.floorId !== section && table.zone !== section) return;
    if (table.status && table.status !== "open") return;
    if (tableHeldForInterval({ tableId: table.id, reservations, at, durationMinutes })) return;
    const capacity = knownCapacity(table);
    if (!capacity) {
      skippedUnverified += 1;
      return;
    }
    if (party < capacity.min || party > capacity.max) return;
    const label = capacity.kind === "operational" ? "operational" : "verified";
    recommendations.push({
      tableId: table.id,
      label: table.label,
      because: `Open, and ${label} for ${capacity.min} to ${capacity.max} covers.`,
    });
  });
  return { ok: true, recommendations, skippedUnverified, writes: 0 };
}

/** Greedy open-table packs that can cover a large party when combined. */
export function recommendTableCombos({ tables = [], partySize, limit = 6 } = {}) {
  const party = Number(partySize);
  if (!Number.isFinite(party) || party < 1) {
    return { ok: false, reason: "party_size_required", combos: [], writes: 0 };
  }
  const open = tables
    .filter((table) => table && !table.removed && table.active !== false && (!table.status || table.status === "open"))
    .map((table) => ({ table, capacity: knownCapacity(table) }))
    .filter((row) => row.capacity)
    .sort((a, b) => b.capacity.max - a.capacity.max);
  const combos = [];
  for (let i = 0; i < open.length && combos.length < limit; i += 1) {
    const pack = [open[i]];
    let seats = open[i].capacity.max;
    for (let j = 0; j < open.length && seats < party; j += 1) {
      if (j === i) continue;
      if (open[j].table.floorId !== open[i].table.floorId) continue;
      pack.push(open[j]);
      seats += open[j].capacity.max;
    }
    if (seats < party) continue;
    combos.push({
      tableIds: pack.map((row) => row.table.id),
      labels: pack.map((row) => row.table.label),
      seats,
      because: `Combine ${pack.map((row) => row.table.label).join(" + ")} for ${seats} operational covers.`,
    });
  }
  return { ok: true, combos, writes: 0 };
}

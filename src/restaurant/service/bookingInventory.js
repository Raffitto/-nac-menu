/**
 * Cover inventory for booking slots (SevenRooms-style soft hold).
 * Operational/verified max seats are the bookable pool.
 * Unverified tables contribute nothing — they are never assumed.
 */

const ACTIVE = new Set(["booked", "arrived", "seated"]);
const HARD = new Set(["assigned", "occupied", "combined", "blocked", "cleaning"]);

function knownSeats(table) {
  if (!table || table.removed || table.active === false) return null;
  if (table.capacity !== "verified" && table.capacity !== "operational") return null;
  return Number.isFinite(table.maxSeats) ? table.maxSeats : null;
}

export function floorCoverCapacity(tables = []) {
  let total = 0;
  let counted = 0;
  tables.forEach((table) => {
    const seats = knownSeats(table);
    if (seats == null) return;
    total += seats;
    counted += 1;
  });
  return { total, counted, writes: 0 };
}

export function slotInventory({ tables = [], reservations = [], date = null } = {}) {
  const { total, counted } = floorCoverCapacity(tables);
  const day = reservations.filter((row) => {
    if (!ACTIVE.has(row.status)) return false;
    if (date && row.date && row.date !== date) return false;
    return true;
  });

  let hardHeld = 0;
  const hardIds = new Set();
  tables.forEach((table) => {
    const seats = knownSeats(table);
    if (seats == null) return;
    if (!HARD.has(table.status)) return;
    hardHeld += seats;
    hardIds.add(table.id);
  });

  // Soft hold: booked/arrived parties with no table yet, same service date.
  const softHeld = day
    .filter((row) => !row.tableId)
    .reduce((sum, row) => sum + (Number.isFinite(row.partySize) ? row.partySize : 0), 0);

  // Seated/assigned parties whose table seats are already in hardHeld — do not double-count.
  // Booked with a pre-assigned table still hard-holds via table status.
  const remaining = Math.max(0, total - hardHeld - softHeld);
  return {
    ok: true,
    total,
    counted,
    hardHeld,
    softHeld,
    remaining,
    full: counted > 0 && remaining <= 0,
    writes: 0,
  };
}

export function canBookParty({ tables = [], reservations = [], partySize, date = null } = {}) {
  const party = Number(partySize);
  if (!Number.isFinite(party) || party < 1) {
    return { ok: false, reason: "party_size_required", writes: 0 };
  }
  const inventory = slotInventory({ tables, reservations, date });
  const active = tables.filter((table) => table && !table.removed && table.active !== false);
  // Only enforce SevenRooms-style cover holds when the whole active floor publishes capacity.
  // A single configured table must not invent a tiny whole-restaurant inventory.
  if (inventory.counted === 0 || inventory.counted < active.length) {
    return { ok: true, reason: "capacity_incomplete", inventory, writes: 0 };
  }
  if (party > inventory.remaining) {
    return { ok: false, reason: "slot_full", inventory, writes: 0 };
  }
  return { ok: true, reason: null, inventory, writes: 0 };
}

export function combinedSeatsFit(tables = [], partySize) {
  const party = Number(partySize);
  if (!Number.isFinite(party) || party < 1) return { ok: false, reason: "party_size_required", seats: null };
  const seats = tables.map(knownSeats);
  if (seats.some((value) => value == null)) {
    return { ok: true, reason: "capacity_unverified", seats: null, fits: true };
  }
  const sum = seats.reduce((a, b) => a + b, 0);
  return { ok: true, reason: null, seats: sum, fits: sum >= party };
}

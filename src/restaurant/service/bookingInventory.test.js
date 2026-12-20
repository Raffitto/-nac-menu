import { canBookParty, combinedSeatsFit, slotInventory } from "./bookingInventory";

const tables = [
  { id: "a", label: "35", status: "open", capacity: "operational", maxSeats: 4, active: true },
  { id: "b", label: "34", status: "open", capacity: "operational", maxSeats: 4, active: true },
  { id: "c", label: "12", status: "occupied", capacity: "operational", maxSeats: 4, active: true },
];

test("slot inventory soft-holds unassigned bookings and hard-holds occupied tables", () => {
  const inventory = slotInventory({
    tables,
    reservations: [
      { id: "r1", status: "booked", partySize: 3, date: "2026-11-16", tableId: null },
      { id: "r2", status: "seated", partySize: 2, date: "2026-11-16", tableId: "c" },
    ],
    date: "2026-11-16",
  });
  expect(inventory.total).toBe(12);
  expect(inventory.hardHeld).toBe(4);
  expect(inventory.softHeld).toBe(3);
  expect(inventory.remaining).toBe(5);
});

test("booking blocks when remaining covers are too small", () => {
  const blocked = canBookParty({
    tables,
    reservations: [{ id: "r1", status: "booked", partySize: 8, date: "2026-11-16", tableId: null }],
    partySize: 5,
    date: "2026-11-16",
  });
  expect(blocked.ok).toBe(false);
  expect(blocked.reason).toBe("slot_full");
});

test("booking stays open when only some tables publish capacity", () => {
  const allowed = canBookParty({
    tables: [
      { id: "a", status: "open", capacity: "verified", maxSeats: 4, active: true },
      { id: "b", status: "open", capacity: "unverified", maxSeats: null, active: true },
    ],
    reservations: [],
    partySize: 8,
    date: "2026-11-16",
  });
  expect(allowed.ok).toBe(true);
  expect(allowed.reason).toBe("capacity_incomplete");
});

test("combined seats fit a party of 8 across two fours", () => {
  const fit = combinedSeatsFit(
    [
      { capacity: "operational", maxSeats: 4 },
      { capacity: "operational", maxSeats: 4 },
    ],
    8,
  );
  expect(fit.fits).toBe(true);
  expect(fit.seats).toBe(8);
});

import { floorPhase, recommendTables, tableHeldForInterval } from "./seatingAdvice";

test("a future reservation does not paint an open table reserved before its window", () => {
  const table = { id: "khobar:35", status: "open" };
  const reservations = [{
    status: "booked",
    tableId: "khobar:35",
    date: "2026-11-16",
    time: "19:00",
    durationMinutes: 90,
  }];
  expect(floorPhase(table, reservations, Date.parse("2026-11-16T12:00:00"))).toBe("");
  expect(floorPhase(table, reservations, Date.parse("2026-11-16T19:15:00"))).toBe("reserved");
  expect(floorPhase(table, [{ status: "arrived", tableId: "khobar:35" }], Date.parse("2026-11-16T12:00:00"))).toBe("arrived");
  expect(floorPhase({ id: "khobar:35", status: "occupied" }, reservations, Date.parse("2026-11-16T19:15:00"))).toBe("");
});

test("a booked table with a time window only holds during that interval", () => {
  const reservations = [{
    id: "r1",
    status: "booked",
    tableId: "khobar:35",
    date: "2026-11-16",
    time: "19:00",
    durationMinutes: 90,
  }];
  expect(tableHeldForInterval({
    tableId: "khobar:35",
    reservations,
    at: Date.parse("2026-11-16T19:30:00"),
    durationMinutes: 60,
  })).toBe(true);
  expect(tableHeldForInterval({
    tableId: "khobar:35",
    reservations,
    at: Date.parse("2026-11-16T12:00:00"),
    durationMinutes: 60,
  })).toBe(false);
});

test("recommendTables skips overlapping holds and unverified seats", () => {
  const result = recommendTables({
    tables: [
      { id: "khobar:35", label: "35", status: "open", capacity: "operational", minSeats: 2, maxSeats: 4, active: true },
      { id: "khobar:12", label: "12", status: "open", capacity: "unverified", minSeats: null, maxSeats: null, active: true },
    ],
    reservations: [{
      id: "r1",
      status: "booked",
      tableId: "khobar:35",
      date: "2026-11-16",
      time: "19:00",
      durationMinutes: 90,
    }],
    partySize: 2,
    at: Date.parse("2026-11-16T19:15:00"),
    durationMinutes: 90,
  });
  expect(result.recommendations).toEqual([]);
  expect(result.skippedUnverified).toBe(1);
});

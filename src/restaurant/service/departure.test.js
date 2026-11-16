import { departureDecision } from "./departure";

test("Left releases the table immediately when nothing is owed and the kitchen is clear", () => {
  expect(departureDecision({ outstandingMinor: 0, openKitchen: 0, turnover: "immediate" })).toEqual({
    ok: true,
    release: "available",
    paymentCaptured: false,
  });
});

test("Cleaning mode keeps the table in turnover after a safe Left", () => {
  expect(departureDecision({ outstandingMinor: 0, openKitchen: 0, turnover: "cleaning" }).release).toBe("cleaning");
});

test("Left does not settle an unpaid bill or abandon an open ticket", () => {
  expect(departureDecision({ outstandingMinor: 6600, openKitchen: 0 }).reason).toBe("outstanding_balance");
  expect(departureDecision({ outstandingMinor: 0, openKitchen: 2 }).reason).toBe("kitchen_open");
  expect(departureDecision({ outstandingMinor: null, openKitchen: 0 }).reason).toBe("price_unresolved");
});

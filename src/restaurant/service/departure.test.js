import { coveredBalance, departureDecision } from "./departure";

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

test("paid split checks stay settled after a partial refund", () => {
  expect(coveredBalance({
    chargesMinor: 1600,
    paymentsMinor: 1600,
    refundsMinor: 100,
  })).toEqual({ owedMinor: 0, netCollectedMinor: 1500, settlement: "partially_refunded" });
  expect(coveredBalance({ chargesMinor: 1600, paymentsMinor: 800 }).owedMinor).toBe(800);
});

test("Left does not settle an unpaid bill or abandon an open ticket", () => {
  expect(departureDecision({ outstandingMinor: 6600, openKitchen: 0 }).reason).toBe("outstanding_balance");
  expect(departureDecision({ outstandingMinor: 0, openKitchen: 2 }).reason).toBe("kitchen_open");
  expect(departureDecision({ outstandingMinor: null, openKitchen: 0 }).reason).toBe("price_unresolved");
});

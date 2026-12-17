import {
  addAllocation,
  allocationKey,
  canSubmitPayment,
  includedVatLabel,
  settledCheckFigures,
  keypadDigit,
  paymentAlreadyRecorded,
  PAYMENT_CHANNELS,
  remainingMinor,
  removeAllocation,
  sectionForTable,
} from "./cashierDesk";

const mada = PAYMENT_CHANNELS.find((row) => row.id === "mada");
const visa = PAYMENT_CHANNELS.find((row) => row.id === "visa");
const mastercard = PAYMENT_CHANNELS.find((row) => row.id === "mastercard");
const cash = PAYMENT_CHANNELS.find((row) => row.id === "cash");

test("an included 15 percent VAT amount is taken out of the total", () => {
  expect(includedVatLabel(67)).toBe("incl. VAT 15%: 8.74 SAR");
  expect(includedVatLabel(100)).toBe("incl. VAT 15%: 13.04 SAR");
});

test("a paid check shows the settled total rather than the zero still due", () => {
  expect(settledCheckFigures({
    finalizedAt: "2026-12-17T17:00:00.000Z",
    total: 67,
    outstanding: 0,
    vatMinor: 874,
    taxableMinor: 5826,
  })).toEqual({ subtotal: 58.26, vat: 8.74, total: 67 });
  expect(settledCheckFigures({
    finalizedAt: "2026-12-17T18:00:00.000Z",
    total: 67,
    outstanding: 0,
    vatMinor: 787,
    taxableMinor: 5243,
  })).toEqual({ subtotal: 52.43, vat: 7.87, total: 60.3 });
  expect(settledCheckFigures({ finalizedAt: null, total: 67, outstanding: 67 })).toBeNull();
});

test("mixed card split leaves a zero remainder without calling a server", () => {
  const started = performance.now();
  const first = addAllocation([], { channel: mastercard, dueMinor: 10100, amountMinor: 4000, id: "a" });
  const second = addAllocation(first.allocations, { channel: mada, dueMinor: 10100, id: "b" });
  expect(performance.now() - started).toBeLessThan(20);
  expect(second.allocations.map((row) => [row.label, row.amountMinor])).toEqual([
    ["Mastercard", 4000],
    ["Mada", 6100],
  ]);
  expect(remainingMinor(10100, second.allocations)).toBe(0);
  expect(canSubmitPayment(10100, second.allocations, false)).toBe(true);
});

test("three allocations and a repeated channel stay local", () => {
  let rows = [];
  rows = addAllocation(rows, { channel: visa, dueMinor: 9000, amountMinor: 3000, id: "1" }).allocations;
  rows = addAllocation(rows, { channel: visa, dueMinor: 9000, amountMinor: 3000, id: "2" }).allocations;
  rows = addAllocation(rows, { channel: cash, dueMinor: 9000, id: "3" }).allocations;
  expect(rows).toHaveLength(3);
  expect(remainingMinor(9000, rows)).toBe(0);
  expect(canSubmitPayment(9000, removeAllocation(rows, "2"), false)).toBe(false);
});

test("cash above the remainder shows change and records only the remainder", () => {
  const result = addAllocation([], { channel: cash, dueMinor: 5000, amountMinor: 10000, id: "cash" });
  expect(result.allocations[0].amountMinor).toBe(5000);
  expect(result.changeMinor).toBe(5000);
  expect(remainingMinor(5000, result.allocations)).toBe(0);
});

test("a card amount above the remainder is refused", () => {
  const result = addAllocation([], { channel: mada, dueMinor: 5000, amountMinor: 6000, id: "card" });
  expect(result.rejected).toBe("over_remaining");
  expect(result.allocations).toEqual([]);
});

test("pay stays disabled until the bill is fully allocated and while a submit is in flight", () => {
  const partial = addAllocation([], { channel: mada, dueMinor: 10100, amountMinor: 4000, id: "a" }).allocations;
  expect(canSubmitPayment(10100, partial, false)).toBe(false);
  const full = addAllocation(partial, { channel: visa, dueMinor: 10100, id: "b" }).allocations;
  expect(canSubmitPayment(10100, full, false)).toBe(true);
  expect(canSubmitPayment(10100, full, true)).toBe(false);
});

test("the same attempt keeps one idempotency key and a timed-out save is recognized", () => {
  const row = { id: "a", tender: "card", amountMinor: 4000 };
  expect(allocationKey("bill-1", row)).toBe(allocationKey("bill-1", row));
  expect(paymentAlreadyRecorded(0, 4000, 4000)).toBe(true);
  expect(paymentAlreadyRecorded(0, 0, 4000)).toBe(false);
});

test("the keypad edits locally and outdoor tables use the lagoon section", () => {
  expect(keypadDigit("", "4")).toBe("4");
  expect(keypadDigit("4", "0")).toBe("40");
  expect(keypadDigit("40.", "129")).toBe("40.");
  expect(sectionForTable({ floorId: "outdoor" })).toBe("outdoor");
  expect(sectionForTable({ floorId: "bar" })).toBe("bar");
});

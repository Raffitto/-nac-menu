import { inclusiveVat } from "../halala";
import { guestCopy, rejectBrowserPrice, singleWinner, tableAvailability } from "./arrivalRules";

test("an open table can be offered and an occupied table cannot", () => {
  const open = { id: "khobar:54", status: "open", active: true };
  expect(tableAvailability({ table: open })).toBe("available");
  expect(tableAvailability({ table: { ...open, status: "occupied" } })).toBe("occupied");
  expect(tableAvailability({ table: { ...open, status: "combined" } })).toBe("occupied");
  expect(tableAvailability({ table: open, suspended: true })).toBe("suspended");
});

test("a same-day reservation blocks self-seating and a future reservation does not", () => {
  const table = { id: "khobar:54", status: "open", active: true };
  const now = new Date("2026-11-18T12:00:00.000Z");
  expect(tableAvailability({
    table,
    now,
    reservations: [{ tableId: table.id, status: "booked", date: "2026-11-18" }],
  })).toBe("reserved");
  expect(tableAvailability({
    table,
    now,
    reservations: [{ tableId: table.id, status: "booked", date: "2026-11-20" }],
  })).toBe("available");
});

test("a browser price cannot replace the server price", () => {
  expect(rejectBrowserPrice(1, 14900).reason).toBe("price_mismatch");
  expect(rejectBrowserPrice(undefined, 14900).ok).toBe(true);
});

test("Black Angus steak at 120 SAR plus House Salad at 29 SAR is 149 SAR including VAT", () => {
  const gross = 12000 + 2900;
  expect(gross).toBe(14900);
  const vat = inclusiveVat(gross);
  expect(vat.grossMinor).toBe(14900);
  expect(vat.vatMinor + vat.taxableMinor).toBe(14900);
});

test("only one simultaneous claim wins", () => {
  expect(singleWinner([{ id: "b", at: 2 }, { id: "a", at: 2 }, { id: "c", at: 1 }])).toBe("c");
});

test("guest copy does not claim the table is occupied before payment", () => {
  expect(guestCopy("available")).toMatch(/when you are ready to pay/i);
  expect(guestCopy("reserved", true)).toMatch(/محجوزة/);
});

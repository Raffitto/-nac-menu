import { hourlySales, presentGuest, remakeRequest, waitRange } from "./operations";

test("a waiter sees an allergy and not the management note or spend", () => {
  const view = presentGuest({
    id: "g",
    name: "Lina",
    allergies: "sesame",
    management_notes: "private",
    spendMinor: 1000,
    phone: "050",
  }, "waiter");
  expect(view.profile.recorded.allergies).toBe("sesame");
  expect(view.profile.recorded.managementNotes).toBeUndefined();
  expect(view.profile.spendStatus).toBe("hidden");
  expect(view.profile.phone).toBeNull();
});

test("hourly sales skip a payment without an amount and waits need five observations", () => {
  const sales = hourlySales([
    { amountMinor: 500, createdAt: "2026-11-18T19:10:00.000Z", testMode: true },
    { amountMinor: null, createdAt: "2026-11-18T19:12:00.000Z", testMode: true },
  ]);
  expect(sales.hours).toEqual([{ hour: "2026-11-18T19", count: 1, amountMinor: 500 }]);
  expect(sales.missingAmounts).toBe(1);
  expect(sales.simulated).toBe(true);
  expect(waitRange([40, 50, 60]).reason).toBe("turnover_observations_insufficient");
});

test("a manager with no linked payments does not see a simulated zero", () => {
  const view = presentGuest({ id: "g", name: "Acceptance", linkedPayments: 0, spendMinor: 0 }, "manager");
  expect(view.profile.spendMinor).toBeNull();
  expect(view.profile.spendStatus).toBe("no_linked_payments");
});

test("a remake cannot carry a charge", () => {
  expect(remakeRequest({ itemId: "item-1", reason: "Dropped" })).toMatchObject({ amountMinor: 0, createsRevenue: false });
  expect(remakeRequest({ itemId: "item-1" }).ok).toBe(false);
});

import { fireEvent, render, screen } from "@testing-library/react";
import CommercialWorkspace from "../connected/CommercialWorkspace";
import { commercialAccess, commercialIntelligence } from "./phase5Analytics";

/**
 * Hand totals for SYNTHETIC_FIXTURE, in halalas.
 * Payments: 12000 + 8000 + 4500 + 2500 = 27000.
 *   2026-08-01T11 = 20000, 2026-08-01T18 = 4500, 2026-08-02T11 = 2500.
 *   2026-08-01 = 24500, 2026-08-02 = 2500.
 * Item lines excluding the cancelled Lamb and the missing Dates amount:
 *   4000 + 4000 + 15000 + 500 + 500 = 24000, but Dates has no amount,
 *   so the item total stays blank.
 * Products with every amount present: Lamb 15000, Hummus 8000, Water 1000.
 * Categories stored: Mains 15000, Mezze 8000, Drinks 500. Two lines have no category.
 * Channel stored: waiter_pos 4000 + 4000 + 15000 = 23000. Three lines have no channel.
 * Adjustments: discounts 1000 + 500 = 1500, refund 2000, complimentary 750, one void.
 * Checks: (12000 + 8000) / 2 = 10000.
 */

const SYNTHETIC_FIXTURE = {
  source: "synthetic_fixture",
  branchId: "synthetic",
  day: "2026-08-01",
  servicePeriodId: "lunch",
  servicePeriods: [],
  payments: [
    { id: "pay-1", amountMinor: 12000, createdAt: "2026-08-01T11:15:00.000Z", testMode: true },
    { id: "pay-2", amountMinor: 8000, createdAt: "2026-08-01T11:45:00.000Z", testMode: true },
    { id: "pay-3", amountMinor: 4500, createdAt: "2026-08-01T18:05:00.000Z", testMode: true },
    { id: "pay-4", amountMinor: 2500, createdAt: "2026-08-02T11:00:00.000Z", testMode: true },
  ],
  itemLines: [
    { id: "i1", itemName: "Hummus", lineMinor: 4000, categoryName: "Mezze", channelName: "waiter_pos", createdAt: "2026-08-01T11:20:00.000Z" },
    { id: "i2", itemName: "Hummus", lineMinor: 4000, categoryName: "Mezze", channelName: "waiter_pos", createdAt: "2026-08-01T11:50:00.000Z" },
    { id: "i3", itemName: "Lamb", lineMinor: 15000, categoryName: "Mains", channelName: "waiter_pos", createdAt: "2026-08-01T18:10:00.000Z" },
    { id: "i4", itemName: "Water", lineMinor: 500, categoryName: null, channelName: null, createdAt: "2026-08-01T18:12:00.000Z" },
    { id: "i5", itemName: "Water", lineMinor: 500, categoryName: "Drinks", channelName: null, createdAt: "2026-08-02T11:05:00.000Z" },
    { id: "i6", itemName: "Lamb", lineMinor: 15000, categoryName: "Mains", channelName: "waiter_pos", status: "cancelled", createdAt: "2026-08-01T18:20:00.000Z" },
    { id: "i7", itemName: "Dates", lineMinor: null, categoryName: null, channelName: null, createdAt: "2026-08-02T11:10:00.000Z" },
  ],
  adjustments: [
    { id: "a1", kind: "discount", amountMinor: 1000 },
    { id: "a2", kind: "discount", amountMinor: 500 },
    { id: "a3", kind: "refund", amountMinor: 2000 },
    { id: "a4", kind: "complimentary", amountMinor: 750 },
    { id: "a5", kind: "void" },
  ],
  bills: [
    { id: "chk-1", grossMinor: 12000, finalized: true },
    { id: "chk-2", grossMinor: 8000, finalized: true },
  ],
  turns: null,
};

test("synthetic fixture totals are the hand-calculated halalas and missing inputs stay blank", () => {
  const report = commercialIntelligence(SYNTHETIC_FIXTURE);

  expect(report.source).toBe("synthetic_fixture");
  expect(report.fixtureLabel).toBe("synthetic_fixture");
  expect(report.liveRestaurant).toBe(false);
  expect(report.recognizedRevenueMinor).toBeNull();
  expect(report.collectedLabel).toBe("simulated_payments_are_not_recognized_revenue");
  expect(report.profitability).toBe("recipe_cost_not_connected");
  expect(report.collectedMinor).toBe(27000);
  expect(report.collectedStatus).toBe("recorded_payment_timestamps");
  expect(report.simulated).toBe(true);
  expect(report.hours.rows).toEqual([
    { hour: "2026-08-01T11", amountMinor: 20000, count: 2 },
    { hour: "2026-08-01T18", amountMinor: 4500, count: 1 },
    { hour: "2026-08-02T11", amountMinor: 2500, count: 1 },
  ]);
  expect(report.days.rows).toEqual([
    { day: "2026-08-01", amountMinor: 24500, count: 3 },
    { day: "2026-08-02", amountMinor: 2500, count: 1 },
  ]);
  expect(report.hours.definition).toMatch(/payment timestamp/);
  expect(report.hours.definition).toMatch(/not recognized revenue/);
  expect(report.days.definition).toMatch(/not recognized revenue/);
  expect(report.servicePeriod.status).toBe("service_period_not_configured");
  expect(report.servicePeriod.applied).toBe(false);
  expect(report.servicePeriod.active).toEqual([]);
  expect(report.itemSalesMinor).toBeNull();
  expect(report.itemSalesStatus).toBe("line_amount_missing");
  expect(report.itemCount).toBe(6);
  expect(report.products).toEqual([
    { name: "Lamb", lines: 1, amountMinor: 15000, status: "recorded_item_lines" },
    { name: "Hummus", lines: 2, amountMinor: 8000, status: "recorded_item_lines" },
    { name: "Water", lines: 2, amountMinor: 1000, status: "recorded_item_lines" },
  ]);
  expect(report.skippedProducts).toEqual([{ name: "Dates", reason: "line_amount_missing" }]);
  expect(report.categories.linesWithoutSnapshot).toBe(2);
  expect(report.categories.rows).toEqual([
    { name: "Mains", lines: 1, amountMinor: 15000, status: "recorded_snapshot" },
    { name: "Mezze", lines: 2, amountMinor: 8000, status: "recorded_snapshot" },
    { name: "Drinks", lines: 1, amountMinor: 500, status: "recorded_snapshot" },
  ]);
  expect(report.channels.linesWithoutSnapshot).toBe(3);
  expect(report.channels.rows).toEqual([
    { name: "waiter_pos", lines: 3, amountMinor: 23000, status: "recorded_snapshot" },
  ]);
  expect(report.adjustments).toMatchObject({
    discountMinor: 1500,
    discountStatus: "recorded_adjustments",
    refundMinor: 2000,
    refundStatus: "recorded_adjustments",
    complimentaryMinor: 750,
    complimentaryStatus: "recorded_adjustments",
    voidCount: 1,
  });
  expect(report.averageCheck).toMatchObject({
    status: "recorded_checks",
    checkCount: 2,
    totalMinor: 20000,
    averageCheckMinor: 10000,
    exact: true,
  });
  expect(report.spendPerGuest).toMatchObject({
    status: "covers_not_joined_to_item_sales",
    spendPerGuestMinor: null,
    covers: null,
  });
  expect(report.turnover).toMatchObject({
    status: "completed_turn_times_not_recorded",
    averageMinutes: null,
  });
  expect(report.outstanding).toEqual({
    definition: "Open bills are not reconciled in this payment and item selection.",
    status: "outstanding_not_in_this_selection",
    amountMinor: null,
  });
  expect(report.drillDown.truncated).toBe(false);
  expect(report.drillDown.rows.map((row) => row.id)).toEqual(["pay-1", "i1", "pay-2", "i2", "pay-3", "i3", "i4"]);
});

test("a missing amount, a zero selection, covers, and turn minutes stay distinct", () => {
  const missingPayment = commercialIntelligence({
    payments: [
      { id: "p", amountMinor: 500, createdAt: "2026-08-01T11:00:00.000Z", testMode: true },
      { id: "q", amountMinor: null, createdAt: "2026-08-01T12:00:00.000Z", testMode: true },
    ],
  });
  expect(missingPayment.collectedMinor).toBeNull();
  expect(missingPayment.collectedStatus).toBe("payment_amount_missing");
  expect(missingPayment.hours.rows).toEqual([{ hour: "2026-08-01T11", amountMinor: 500, count: 1 }]);

  const empty = commercialIntelligence({ payments: [], itemLines: [], adjustments: [], bills: [] });
  expect(empty.collectedMinor).toBe(0);
  expect(empty.collectedStatus).toBe("no_payments_in_selection");
  expect(empty.adjustments.discountMinor).toBe(0);
  expect(empty.adjustments.discountStatus).toBe("verified_zero");
  expect(empty.adjustments.refundMinor).toBe(0);
  expect(empty.adjustments.complimentaryMinor).toBe(0);
  expect(empty.adjustments.voidCount).toBe(0);
  expect(empty.itemSalesMinor).toBe(0);
  expect(empty.averageCheck).toMatchObject({ checkCount: 0, totalMinor: 0, averageCheckMinor: null, status: "no_checks_in_selection" });

  const missingDiscount = commercialIntelligence({
    adjustments: [{ kind: "discount", amountMinor: null }, { kind: "refund", amountMinor: 100 }],
  });
  expect(missingDiscount.adjustments.discountMinor).toBeNull();
  expect(missingDiscount.adjustments.discountStatus).toBe("adjustment_amount_missing");
  expect(missingDiscount.adjustments.refundMinor).toBe(100);

  const withCovers = commercialIntelligence({
    itemLines: [
      { itemName: "Soup", lineMinor: 3000, covers: 2 },
      { itemName: "Soup", lineMinor: 3000, covers: 1 },
    ],
  });
  expect(withCovers.spendPerGuest).toMatchObject({ status: "recorded_on_item_rows", spendPerGuestMinor: 2000, covers: 3 });
  const missingCover = commercialIntelligence({
    itemLines: [
      { itemName: "Soup", lineMinor: 3000, covers: 2 },
      { itemName: "Soup", lineMinor: 3000 },
    ],
  });
  expect(missingCover.spendPerGuest).toMatchObject({ status: "covers_not_joined_to_item_sales", spendPerGuestMinor: null });

  const turns = commercialIntelligence({
    turns: [{ completed: true, durationMinutes: 40 }, { completed: true, durationMinutes: 80 }],
  });
  expect(turns.turnover).toMatchObject({ status: "recorded_completed_turns", averageMinutes: 60, samples: 2 });
  const missingTurn = commercialIntelligence({
    turns: [{ completed: true, durationMinutes: 40 }, { completed: true }],
  });
  expect(missingTurn.turnover).toMatchObject({ status: "turn_duration_missing", averageMinutes: null });
});

test("a split parent is not an extra check and an unreadable total is not zero", () => {
  const split = commercialIntelligence({
    bills: [
      { id: "parent", grossMinor: 20000, finalized: true },
      { id: "c1", grossMinor: 12000, finalized: true },
      { id: "c2", grossMinor: 8000, finalized: true },
    ],
    splits: [
      { billId: "parent", checkBillId: "c1", amountMinor: 12000 },
      { billId: "parent", checkBillId: "c2", amountMinor: 8000 },
    ],
  });
  expect(split.averageCheck).toMatchObject({ checkCount: 2, totalMinor: 20000, averageCheckMinor: 10000 });

  const broken = commercialIntelligence({
    bills: [{ id: "parent", grossMinor: 20000, finalized: true }],
    splits: [
      { billId: "parent", checkBillId: "c1", amountMinor: 12000 },
      { billId: "parent", checkBillId: "c2", amountMinor: null },
    ],
  });
  expect(broken.averageCheck.averageCheckMinor).toBeNull();
  expect(broken.averageCheck.status).toBe("check_total_missing");
  expect(commercialIntelligence({}).averageCheck.status).toBe("check_count_not_recorded");
});

test("service periods are not invented and a stored window filters collections", () => {
  const refused = commercialIntelligence({
    ...SYNTHETIC_FIXTURE,
    servicePeriodId: "lunch",
    servicePeriods: [],
  });
  expect(refused.servicePeriod.status).toBe("service_period_not_configured");
  expect(refused.servicePeriod.active).toEqual([]);
  expect(refused.collectedMinor).toBe(27000);

  const late = commercialIntelligence({
    ...SYNTHETIC_FIXTURE,
    servicePeriodId: "late",
    servicePeriods: [{ id: "late", name: "Late service", startsAt: "11:00", endsAt: "12:00", active: true }],
  });
  expect(late.servicePeriod).toMatchObject({ status: "service_period_applied", applied: true, name: "Late service" });
  expect(late.collectedMinor).toBe(22500);
  expect(late.hours.rows).toEqual([
    { hour: "2026-08-01T11", amountMinor: 20000, count: 2 },
    { hour: "2026-08-02T11", amountMinor: 2500, count: 1 },
  ]);
  expect(late.days.rows).toEqual([
    { day: "2026-08-01", amountMinor: 20000, count: 2 },
    { day: "2026-08-02", amountMinor: 2500, count: 1 },
  ]);
  expect(late.products.map((row) => [row.name, row.amountMinor])).toEqual([["Hummus", 8000], ["Water", 500]]);
  expect(late.categories.linesWithoutSnapshot).toBe(1);
  expect(late.channels).toMatchObject({
    linesWithoutSnapshot: 2,
    rows: [{ name: "waiter_pos", lines: 2, amountMinor: 8000, status: "recorded_snapshot" }],
  });
  expect(late.adjustments.discountMinor).toBeNull();
  expect(late.adjustments.discountStatus).toBe("adjustment_timestamp_missing");
  expect(late.averageCheck.status).toBe("check_timestamp_missing");
  expect(late.averageCheck.averageCheckMinor).toBeNull();
});

test("drill-down keeps 20 ids and other roles cannot read revenue", () => {
  const payments = Array.from({ length: 21 }, (_, index) => ({
    id: `pay-${String(index + 1).padStart(2, "0")}`,
    amountMinor: 100,
    createdAt: `2026-08-01T10:${String(index).padStart(2, "0")}:00.000Z`,
    testMode: true,
  }));
  const drill = commercialIntelligence({ payments, day: "2026-08-01" });
  expect(drill.drillDown.rows).toHaveLength(20);
  expect(drill.drillDown.truncated).toBe(true);
  expect(drill.drillDown.omitted).toBe(1);
  expect(drill.drillDown.rows[0].id).toBe("pay-01");
  expect(drill.drillDown.rows[19].id).toBe("pay-20");
  expect(drill.drillDown.rows.some((row) => row.id === "pay-21")).toBe(false);
  expect(commercialIntelligence({ payments, day: null }).drillDown.status).toBe("day_not_selected");
  expect(commercialIntelligence({ payments, day: null }).drillDown.rows).toEqual([]);

  expect(commercialAccess("manager")).toEqual({ ok: true });
  expect(commercialAccess("cashier")).toEqual({ ok: true });
  expect(commercialAccess("waiter")).toEqual({ ok: false, reason: "revenue_restricted" });
  expect(commercialAccess("supervisor")).toEqual({ ok: false, reason: "revenue_restricted" });
  expect(commercialAccess("administrator")).toEqual({ ok: false, reason: "revenue_restricted" });
});

test("the workspace does not present the synthetic fixture as the live restaurant", async () => {
  const synthetic = commercialIntelligence(SYNTHETIC_FIXTURE);
  const live = commercialIntelligence({ ...SYNTHETIC_FIXTURE, source: "branch_recorded_rows" });
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ json: async () => synthetic });
  const view = render(<CommercialWorkspace token="token" />);
  fireEvent.click(screen.getByRole("button", { name: "Show commercial intelligence" }));
  expect(await screen.findByText("Synthetic fixture. This is not the live restaurant.")).toBeInTheDocument();
  expect(screen.queryByText(/branch's recorded rows/)).not.toBeInTheDocument();
  expect(screen.getByText(/Collected 270.00 SAR/)).toBeInTheDocument();
  expect(screen.getByText(/Item sales line_amount_missing/)).toBeInTheDocument();
  expect(screen.queryByText(/Item sales 0.00 SAR/)).not.toBeInTheDocument();
  expect(screen.getByText(/Spend per guest covers_not_joined_to_item_sales/)).toBeInTheDocument();
  expect(screen.getByText(/Outstanding outstanding_not_in_this_selection/)).toBeInTheDocument();
  expect(screen.getAllByText(/service_period_not_configured/).length).toBeGreaterThan(0);
  expect(screen.queryByRole("option", { name: /Lunch/ })).not.toBeInTheDocument();
  expect(screen.getAllByText(/not recognized revenue/).length).toBeGreaterThan(0);

  global.fetch = jest.fn().mockResolvedValue({ json: async () => live });
  view.rerender(<CommercialWorkspace token="token" />);
  fireEvent.click(screen.getByRole("button", { name: "Show commercial intelligence" }));
  expect(await screen.findByText(/branch's recorded rows/)).toBeInTheDocument();
  expect(screen.queryByText(/Synthetic fixture/)).not.toBeInTheDocument();
  global.fetch = original;
});

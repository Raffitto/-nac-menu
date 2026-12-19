import {
  attendanceForecast,
  capacityStatement,
  commercialSplit,
  draftAutomation,
  paceReservations,
  repeatDecision,
  sourceCounts,
} from "./phase3";

test("pacing uses recorded times and does not invent a peak", () => {
  const pace = paceReservations([
    { status: "booked", time: "19:30", partySize: 2 },
    { status: "booked", time: null, partySize: 4 },
    { status: "cancelled", time: "19:00", partySize: 2 },
  ]);
  expect(pace.hours).toEqual([{ hour: "19:00", parties: 1, covers: 2, missingCovers: 0 }]);
  expect(pace.missingTime).toBe(1);
  expect(pace.peakStatus).toBe("observed_mode");
  expect(paceReservations([]).peakHour).toBeNull();
});

test("unverified tables do not become a seat count", () => {
  expect(capacityStatement([{ capacity: "unverified", maxSeats: 4 }])).toMatchObject({ status: "capacity_not_verified", seats: null });
  expect(capacityStatement([{ capacity: "operational", maxSeats: 4 }]).status).toBe("operational_estimate_not_surveyed");
});

test("collections stay separate from item sales and a changed price is not repeated", () => {
  const split = commercialSplit({
    itemLines: [{ lineMinor: 9500 }, { lineMinor: null }],
    payments: [{ amountMinor: 9500, testMode: true }],
    adjustments: [{ kind: "discount", amountMinor: 500 }],
  });
  expect(split.itemSalesStatus).toBe("line_amount_missing");
  expect(split.collectedLabel).toBe("simulated_payments_are_not_recognized_revenue");
  expect(split.profitability).toBe("recipe_cost_not_connected");
  expect(repeatDecision({ previousUnit: 79, currentUnit: 82, available: true }).reason).toBe("price_changed");
  expect(repeatDecision({ previousUnit: 79, currentUnit: 79, available: true })).toMatchObject({ staged: true, requiresSend: true });
});

test("a new automation stays inactive and cannot move money", () => {
  expect(draftAutomation({ name: "VIP arrival", action: "notify", when: "reservation_arrived" }).status).toBe("inactive");
  expect(draftAutomation({ name: "Comp", action: "complimentary" }).reason).toBe("financial_action_forbidden");
  expect(sourceCounts([{ source: null }]).reason).toBe("reservation_source_not_recorded");
  expect(attendanceForecast([10, 12]).reason).toBe("insufficient_observations");
});

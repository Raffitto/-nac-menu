import { calendarDate, dateContract, resolveBusinessDate } from "./businessDate";

test("a time after midnight stays on the previous business date until the configured boundary", () => {
  const afterMidnight = "2026-11-21T21:30:00.000Z";
  expect(calendarDate(afterMidnight)).toBe("2026-11-22");
  expect(resolveBusinessDate(afterMidnight, null)).toMatchObject({ status: "not_configured", date: null });
  expect(resolveBusinessDate(afterMidnight, { start: "06:00" })).toMatchObject({
    status: "recorded",
    date: "2026-11-21",
    boundary: "06:00",
  });
  expect(resolveBusinessDate("2026-11-22T04:00:00.000Z", "06:00")).toMatchObject({
    status: "recorded",
    date: "2026-11-22",
  });
});

test("the approved Khobar boundary keeps the early morning on the previous business date", () => {
  expect(resolveBusinessDate("2026-11-21T22:00:00.000Z", "06:00").date).toBe("2026-11-21");
  expect(resolveBusinessDate("2026-11-22T02:59:00.000Z", "06:00").date).toBe("2026-11-21");
  expect(resolveBusinessDate("2026-11-22T03:00:00.000Z", "06:00").date).toBe("2026-11-22");
  expect(resolveBusinessDate("2026-11-22T20:00:00.000Z", "06:00").date).toBe("2026-11-22");
});

test("missing timestamps and reservation dates stay unknown", () => {
  const dates = dateContract({ occurredAt: null, reservationServiceDate: null, boundary: "06:00" });
  expect(dates.calendarDate).toEqual({ status: "unknown", date: null });
  expect(dates.businessDate.status).toBe("unknown");
  expect(dates.reservationServiceDate).toEqual({ status: "not_recorded", date: null });
  expect(dateContract({
    occurredAt: "2026-11-22T15:00:00.000Z",
    reservationServiceDate: "2026-11-22",
    boundary: "06:00",
    settlement: true,
  }).settlementDate.date).toBe("2026-11-22");
});

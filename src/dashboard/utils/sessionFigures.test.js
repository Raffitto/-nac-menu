import { qrSessionPeriodLabel, qrSessionsForPeriod, returningSessionPercent } from "./sessionFigures";

test("QR session label follows the active reporting period", () => {
  expect(qrSessionPeriodLabel("today")).toBe("QR sessions · Today");
  expect(qrSessionPeriodLabel("7d")).toBe("QR sessions · 7D");
  expect(qrSessionPeriodLabel("month")).toBe("QR sessions · Month-to-date");
  expect(qrSessionPeriodLabel("custom")).toBe("QR sessions · custom period");
  expect(qrSessionPeriodLabel("today")).not.toMatch(/all time/i);
});

test("the period figure is a distinct session count, not an event count", () => {
  const figures = {
    by_event_type: { qr_session_start: 9 },
    funnel: { distinct_session_hashes: true, qr_scans: 2 },
  };
  expect(qrSessionsForPeriod(figures)).toBe(2);
  expect(qrSessionsForPeriod({ by_event_type: { qr_session_start: 9 } })).toBeNull();
  expect(returningSessionPercent(figures)).toBeNull();
});

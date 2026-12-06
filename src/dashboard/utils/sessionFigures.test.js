import {
  QR_SESSIONS_ALL_TIME_LABEL,
  qrSessionsAllTime,
  returningSessionPercent,
} from "./sessionFigures";

test("QR Sessions (all time) uses distinct hashes, not the event count", () => {
  expect(QR_SESSIONS_ALL_TIME_LABEL).toBe("QR Sessions (all time)");
  const figures = {
    by_event_type: { qr_session_start: 9 },
    funnel: { distinct_session_hashes: true, qr_scans: 2, category_opens: 3 },
  };
  expect(qrSessionsAllTime(figures)).toBe(2);
  expect(qrSessionsAllTime({ by_event_type: { qr_session_start: 9 } })).toBeNull();
});

test("an omitted returning metric is not shown as zero", () => {
  const figures = {
    by_event_type: { qr_session_start: 4 },
    funnel: { distinct_session_hashes: true, qr_scans: 2 },
  };
  expect(returningSessionPercent(figures)).toBeNull();
  expect(returningSessionPercent({ ...figures, returning_sessions: 1 })).toBe(50);
});

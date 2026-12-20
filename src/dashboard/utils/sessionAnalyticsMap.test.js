import { mapBiToSessionAggregates } from "./sessionAnalyticsMap";

test("session counts stay on published distinct hashes", () => {
  const mapped = mapBiToSessionAggregates({
    total_sessions: 4,
    today_qr_sessions: 2,
    by_event_type: { qr_session_start: 9 },
    funnel: { distinct_session_hashes: true, qr_scans: 2, category_opens: 3 },
  });
  expect(mapped.today_qr_sessions).toBe(2);
  expect(mapped.total_sessions).toBe(4);
  expect(mapped.funnel.category_opens).toBe(3);
  expect(mapped.bounce_sessions).toBeNull();
  expect(mapped.deep_sessions).toBeNull();
  expect(mapped.returning_sessions).toBeNull();
  expect(mapped.today_unique_sessions).toBeNull();
});

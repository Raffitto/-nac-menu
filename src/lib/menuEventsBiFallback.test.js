import { aggregateRows } from "./menuEventsBiFallback";

test("fallback counts a session once and does not publish returning sessions", () => {
  const now = new Date().toISOString();
  const rows = [
    { event_type: "qr_session_start", session_id: "hash-a", created_at: now, branch_id: "khobar" },
    { event_type: "qr_session_start", session_id: "hash-a", created_at: now, branch_id: "khobar" },
    { event_type: "qr_session_start", session_id: "hash-b", created_at: now, branch_id: "khobar" },
    { event_type: "item_open", session_id: "hash-b", created_at: now, branch_id: "khobar" },
  ];
  const payload = aggregateRows(rows, new Date());
  expect(payload.by_event_type.qr_session_start).toBe(3);
  expect(payload.today_qr_sessions).toBe(2);
  expect(payload.total_sessions).toBe(2);
  expect(Object.prototype.hasOwnProperty.call(payload, "returning_sessions")).toBe(false);
});

import { evidenceAccess, projectEvidence, readRestaurantEvidence } from "./evidenceFeed";

const session = { email: "manager.khobar@nac.test", role: "manager", branchId: "khobar", audience: "development" };

test("only branch evidence roles can read and nobody can write", () => {
  expect(evidenceAccess(session)).toMatchObject({ ok: true, writable: false, writes: 0 });
  expect(evidenceAccess({ ...session, role: "waiter" }).reason).toBe("evidence_forbidden");
  expect(evidenceAccess({ ...session, role: "host" }).reason).toBe("evidence_forbidden");
  expect(evidenceAccess({ ...session, role: "kitchen" }).reason).toBe("evidence_forbidden");
  expect(evidenceAccess({ ...session, audience: "management", mfaVerified: false }).reason).toBe("evidence_forbidden");
  expect(evidenceAccess({ ...session, audience: "service", role: "cashier" }).ok).toBe(true);
});

test("events keep source identity and do not treat simulated payments as revenue", () => {
  const bundle = {
    reservations: [{ id: "res-1", branch_id: "khobar", status: "arrived", service_date: "2026-11-22", table_id: "t1", created_at: "2026-11-22T16:00:00.000Z" }, { id: "res-2", branch_id: "riyadh", status: "booked", created_at: "2026-11-22T16:00:00.000Z" }],
    sessions: [{ id: "sess-1", branch_id: "khobar", table_id: "t1", status: "open", created_at: "2026-11-22T16:05:00.000Z" }],
    items: [{ id: "item-1", branch_id: "khobar", order_id: "order-1", session_id: "sess-1", catalogue_item_id: "latte", station_code: "bar", priced_at: "2026-11-22T16:06:00.000Z" }],
    payments: [{ id: "pay-1", branch_id: "khobar", tenant_id: "nac-local", amount_minor: 2400, test_mode: true, actor_email: "cashier.khobar@nac.test", session_id: "sess-1", created_at: "2026-11-22T16:10:00.000Z" }],
    drawer: [
      { id: "draw-1", branch_id: "khobar", kind: "refund", amount_minor: 1000, test_mode: true, payment_id: "pay-1", actor_email: "cashier.khobar@nac.test", created_at: "2026-11-22T16:12:00.000Z" },
      { id: "draw-2", branch_id: "khobar", kind: "reversal", amount_minor: 1000, test_mode: true, reverses_entry_id: "draw-1", created_at: "2026-11-22T16:13:00.000Z" },
    ],
  };
  const first = projectEvidence(bundle, "khobar");
  const second = projectEvidence(bundle, "khobar");
  expect(second.map((row) => row.identity)).toEqual(first.map((row) => row.identity));
  expect(first.map((row) => row.eventType)).toEqual(["reservation_arrived", "session_open", "kitchen_routed", "payment", "refund", "reversal"]);
  expect(first.some((row) => row.branchId === "riyadh")).toBe(false);
  const payment = first.find((row) => row.eventType === "payment");
  expect(payment.financial).toMatchObject({ source: "restaurant_simulated", recognizedRevenue: false, testMode: true });
  expect(payment.testMode).toBe(true);
  expect(first.find((row) => row.eventType === "reversal").reversesId).toBe("draw-1");
  expect(first.every((row) => row.inventory.stockDeducted === false)).toBe(true);
  expect(JSON.stringify(first)).not.toMatch(/phone|pin_hash|guest_name/i);
  expect(first.find((row) => row.eventType === "reservation_arrived").serviceDate).toEqual({ status: "recorded", date: "2026-11-22" });
});

test("the reader issues only select statements", async () => {
  const seen = [];
  const result = await readRestaurantEvidence(async (sql) => {
    seen.push(sql);
    return { rows: [] };
  }, session);
  expect(result).toMatchObject({ ok: true, writable: false, writes: 0, events: [] });
  expect(seen.length).toBe(5);
  expect(seen.every((sql) => /^\s*select\s/i.test(sql))).toBe(true);
});

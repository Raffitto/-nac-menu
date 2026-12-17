import fs from "fs";
import path from "path";
import pg from "pg";
import { evidenceAccess, filterEvidence, projectEvidence, readRestaurantEvidence } from "./evidenceFeed";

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
  expect(first.every((row) => row.recordKind === "snapshot" && row.historicalTransition === false)).toBe(true);
  const withBoundary = projectEvidence(bundle, "khobar", "06:00");
  expect(withBoundary.find((row) => row.eventType === "payment").dates.businessDate.status).toBe("recorded");
  const audits = projectEvidence({
    audits: [
      { id: "a1", branch_id: "khobar", action: "reservation_arrived", entity_id: "res-1", actor_email: "host.khobar@nac.test", detail: { table_id: "t1", guest_name: "Hidden" }, created_at: "2026-11-22T16:01:00.000Z" },
      { id: "a2", branch_id: "khobar", action: "guest_created", entity_id: "guest-1", created_at: "2026-11-22T16:00:00.000Z" },
    ],
  }, "khobar");
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({ recordKind: "audit", historicalTransition: true, eventType: "reservation_arrived" });
  expect(audits[0].audit.detail).toEqual({ table_id: "t1" });
  expect(JSON.stringify(audits)).not.toMatch(/Hidden/);
});

test("simulated payment and refund audits keep test mode and minor units", () => {
  const events = projectEvidence({
    payments: [{ id: "pay-1", branch_id: "khobar", tenant_id: "nac-local", amount_minor: 1350, test_mode: true, session_id: "sess-1", created_at: "2026-11-22T16:10:00.000Z" }],
    drawer: [{ id: "draw-1", branch_id: "khobar", tenant_id: "nac-local", kind: "refund", amount_minor: 100, test_mode: true, payment_id: "pay-1", session_id: "sess-1", created_at: "2026-11-22T16:12:00.000Z" }],
    audits: [
      {
        id: "a-pay",
        branch_id: "khobar",
        tenant_id: "nac-local",
        action: "simulated_payment",
        entity_id: "pay-1",
        detail: { bill_id: "bill:sess-1:check:1", amount_minor: 1350, method: "cash", test_mode: true, payment_captured: false },
        session_id: "sess-1",
        test_mode: true,
        amount_minor: 1350,
        bill_id: "bill:sess-1:check:1",
        created_at: "2026-11-22T16:10:01.000Z",
      },
      {
        id: "a-ref",
        branch_id: "khobar",
        tenant_id: "nac-local",
        action: "drawer_entry",
        entity_id: "draw-1",
        detail: { kind: "refund", amount_minor: 100, method: "cash", bill_id: "bill:sess-1:check:1", payment: "pay-1", test_mode: true, resulting_state: "refund" },
        session_id: "sess-1",
        test_mode: true,
        amount_minor: 100,
        bill_id: "bill:sess-1:check:1",
        payment_id: "pay-1",
        created_at: "2026-11-22T16:12:01.000Z",
      },
    ],
  }, "khobar");
  const payment = events.find((row) => row.recordKind === "snapshot" && row.eventType === "payment");
  const refund = events.find((row) => row.recordKind === "snapshot" && row.eventType === "refund");
  const paymentAudit = events.find((row) => row.recordKind === "audit" && row.eventType === "simulated_payment");
  const refundAudit = events.find((row) => row.recordKind === "audit" && row.eventType === "drawer_entry");
  expect(payment.financial).toMatchObject({ source: "restaurant_simulated", testMode: true, recognizedRevenue: false, amountMinor: 1350 });
  expect(paymentAudit.financial).toMatchObject({
    source: "restaurant_simulated",
    testMode: true,
    recognizedRevenue: false,
    amountMinor: 1350,
    paymentId: "pay-1",
    billId: "bill:sess-1:check:1",
    parentBillId: "bill:sess-1",
    sessionId: "sess-1",
  });
  expect(paymentAudit).toMatchObject({
    historicalTransition: true,
    branchId: "khobar",
    tenantId: "nac-local",
    sessionId: "sess-1",
    sourceId: "audit:a-pay",
  });
  expect(refund.financial).toMatchObject({ source: "refund", testMode: true, recognizedRevenue: false, amountMinor: 100 });
  expect(refundAudit.financial).toMatchObject({
    source: "refund",
    testMode: true,
    recognizedRevenue: false,
    amountMinor: 100,
    paymentId: "pay-1",
    refundId: "draw-1",
    parentBillId: "bill:sess-1",
  });
  expect(JSON.stringify([payment, refund, paymentAudit, refundAudit])).not.toMatch(/restaurant_operational/);
});

test("the reader issues only select statements", async () => {
  const seen = [];
  const result = await readRestaurantEvidence(async (sql) => {
    seen.push(sql);
    return { rows: [] };
  }, session);
  expect(result).toMatchObject({ ok: true, writable: false, writes: 0, contractVersion: "9.0", events: [] });
  expect(seen.length).toBe(7);
  expect(seen.every((sql) => /^\s*select\s/i.test(sql))).toBe(true);
});

test("optional evidence filters keep a stable cursor and do not treat snapshots as transitions", () => {
  const events = projectEvidence({
    reservations: [{ id: "res-1", branch_id: "khobar", status: "arrived", service_date: "2026-11-22", created_at: "2026-11-21T22:30:00.000Z" }],
    audits: [{ id: "a1", branch_id: "khobar", action: "reservation_arrived", entity_id: "res-1", created_at: "2026-11-21T22:31:00.000Z", detail: {} }],
  }, "khobar", "06:00");
  expect(events.find((row) => row.recordKind === "snapshot").dates.businessDate.date).toBe("2026-11-21");
  const first = filterEvidence(events, { recordKind: "snapshot", limit: "1" });
  const second = filterEvidence(events, { recordKind: "snapshot", limit: "1", cursor: first.page.nextCursor });
  expect(first.events).toHaveLength(1);
  expect(second.page.complete).toBe(true);
  expect(filterEvidence(events, { cursor: "missing" }).reason).toBe("cursor_not_found");
  expect(filterEvidence(events, { businessDate: "2026-11-22" }).events).toHaveLength(0);
});

test("the api role cannot update an audit row", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const api = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "nac_restaurant_api",
    password: env.LOCAL_API_ROLE_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await api.connect();
  try {
    await api.query("begin");
    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(api.query("update restaurant_audit_events set action = 'tampered' where false")).rejects.toThrow(/permission denied/);
    await api.query("rollback");
  } finally {
    await api.query("rollback").catch(() => {});
    await api.end();
  }
});

function readLocalEnv() {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

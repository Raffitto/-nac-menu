import { createOrderOutbox } from "./outbox";
import { flushWaiterQueue, paymentMustNotQueue, queueInterruptedOrder } from "./waiterQueue";

test("a failed sync keeps the order and a retry does not fire the kitchen twice", async () => {
  const store = [];
  const outbox = createOrderOutbox(store);
  const order = {
    idempotencyKey: "outage-1",
    branchId: "khobar",
    tenantId: "nac-local",
    employeeId: "waiter.khobar@nac.test",
    sessionId: "session-1",
    occurredAt: "2026-11-22T18:00:00.000Z",
    lines: [{ itemId: "latte", quantity: 1 }],
  };
  expect(outbox.enqueue(order).idempotent).toBe(false);
  expect(outbox.enqueue(order).idempotent).toBe(true);
  expect(outbox.enqueue({ ...order, branchId: "riyadh" }).reason).toBe("branch_forbidden");
  const outage = await outbox.flush(async () => {
    throw new Error("offline");
  });
  expect(outage).toMatchObject({ ok: false, reason: "network_unavailable", queued: 1 });
  expect(store[0].status).toBe("queued");
  expect(store[0].occurredAt).toBe("2026-11-22T18:00:00.000Z");
  const sent = [];
  const restored = await outbox.flush(async (row) => {
    sent.push(row.idempotencyKey);
    return { ok: true, serverId: "order-outage-1", idempotent: sent.length > 1 };
  });
  expect(restored).toMatchObject({ ok: true, delivered: 1, queued: 0 });
  expect(sent).toEqual(["outage-1"]);
  expect(store[0].status).toBe("acknowledged");
  expect(store[0].kitchenFired).toBe(true);
  const again = await outbox.flush(async () => {
    sent.push("second");
    return { ok: true };
  });
  expect(again.delivered).toBe(0);
  expect(sent).toEqual(["outage-1"]);
});

test("a closed session is not submitted and a payment is not queued", async () => {
  const storage = new Map();
  const memory = {
    getItem: (key) => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, value),
  };
  expect(paymentMustNotQueue("recordSimulatedPayment")).toBe(true);
  expect(paymentMustNotQueue("settleSimulatedCheck")).toBe(true);
  expect(queueInterruptedOrder(memory, {
    action: "recordSimulatedPayment",
    payload: {},
    branchId: "khobar",
    tenantId: "nac-local",
    occurredAt: "2026-11-22T18:00:00.000Z",
  }).reason).toBe("offline_payment_forbidden");
  const queued = queueInterruptedOrder(memory, {
    action: "addItem",
    payload: ["session-old", { clientKey: "line-1", itemId: "latte", quantity: 1 }],
    branchId: "khobar",
    tenantId: "nac-local",
    employeeId: "waiter.khobar@nac.test",
    occurredAt: "2026-11-22T18:00:00.000Z",
  });
  expect(queued.ok).toBe(true);
  const flushed = await flushWaiterQueue(memory, {
    send: async () => ({ ok: true }),
    authorize: async () => ({ ok: false, reason: "session_not_open" }),
  });
  expect(flushed.delivered).toBe(0);
  const saved = JSON.parse(memory.getItem("nac-waiter-outbox"));
  expect(saved[0].status).toBe("failed");
  expect(saved[0].reason).toBe("session_not_open");
  expect(saved[0].kitchenFired).toBe(false);
});

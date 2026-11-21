import { createOrderOutbox } from "./outbox";

test("a failed sync keeps the order and a retry does not duplicate it", async () => {
  const store = [];
  const outbox = createOrderOutbox(store);
  const order = {
    idempotencyKey: "outage-1",
    branchId: "khobar",
    tenantId: "nac-local",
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
    return { ok: true, serverId: "order-outage-1" };
  });
  expect(restored).toMatchObject({ ok: true, delivered: 1, queued: 0 });
  expect(sent).toEqual(["outage-1"]);
  expect(store[0].serverId).toBe("order-outage-1");
});

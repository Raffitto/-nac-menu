/** Durable order queue for a branch hub. It does not authorize cards or capture payments. */

const OPEN = new Set(["queued"]);

export function createOrderOutbox(store = []) {
  return {
    pending() {
      return store.filter((row) => OPEN.has(row.status)).map((row) => ({ ...row }));
    },
    enqueue(order = {}) {
      if (!order.idempotencyKey || !order.branchId || !order.tenantId || !order.occurredAt) {
        return { ok: false, reason: "order_incomplete" };
      }
      const existing = store.find((row) => row.idempotencyKey === order.idempotencyKey);
      if (existing) {
        if (existing.branchId !== order.branchId || existing.tenantId !== order.tenantId) {
          return { ok: false, reason: "branch_forbidden" };
        }
        return { ok: true, idempotent: true, order: { ...existing } };
      }
      const queued = {
        idempotencyKey: order.idempotencyKey,
        branchId: order.branchId,
        tenantId: order.tenantId,
        employeeId: order.employeeId || null,
        tableId: order.tableId || null,
        sessionId: order.sessionId || null,
        occurredAt: order.occurredAt,
        action: order.action || "addItem",
        payload: order.payload || null,
        lines: Array.isArray(order.lines) ? order.lines.map((line) => ({ ...line })) : [],
        status: "queued",
        attempts: 0,
        kitchenFired: false,
        reason: null,
      };
      store.push(queued);
      return { ok: true, idempotent: false, order: { ...queued } };
    },
    async flush(send, authorize) {
      let delivered = 0;
      for (const row of store) {
        if (row.status !== "queued") continue;
        if (authorize) {
          const gate = await authorize(row);
          if (!gate?.ok) {
            row.status = "failed";
            row.reason = gate?.reason || "session_not_authorized";
            continue;
          }
        }
        row.status = "submitted";
        row.attempts += 1;
        try {
          const result = await send({ ...row, lines: row.lines.map((line) => ({ ...line })) });
          if (!result || result.ok !== true) {
            row.status = "failed";
            row.reason = result?.reason || "sync_failed";
            continue;
          }
          row.status = "acknowledged";
          row.kitchenFired = result.idempotent !== true;
          row.serverId = result.serverId || null;
          row.reason = null;
          delivered += 1;
        } catch (error) {
          row.status = "queued";
          row.reason = "network_unavailable";
          return {
            ok: false,
            reason: "network_unavailable",
            delivered,
            queued: this.pending().length,
            error: error.message,
          };
        }
      }
      return { ok: true, delivered, queued: this.pending().length };
    },
  };
}

const STORAGE_KEY = "nac-waiter-outbox";

export function loadOrderOutbox(storage) {
  let parsed = [];
  try {
    parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "[]");
  } catch {
    parsed = [];
  }
  const store = Array.isArray(parsed) ? parsed : [];
  return { store, outbox: createOrderOutbox(store) };
}

export function saveOrderOutbox(storage, store) {
  storage.setItem(STORAGE_KEY, JSON.stringify(store));
}

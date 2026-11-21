/** Durable order queue for a branch hub. It does not authorize cards or capture payments. */

export function createOrderOutbox(store = []) {
  return {
    pending() {
      return store.filter((row) => row.status === "queued").map((row) => ({ ...row }));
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
        occurredAt: order.occurredAt,
        lines: Array.isArray(order.lines) ? order.lines.map((line) => ({ ...line })) : [],
        status: "queued",
        attempts: 0,
      };
      store.push(queued);
      return { ok: true, idempotent: false, order: { ...queued } };
    },
    async flush(send) {
      let delivered = 0;
      for (const row of store) {
        if (row.status !== "queued") continue;
        row.attempts += 1;
        try {
          const result = await send({ ...row, lines: row.lines.map((line) => ({ ...line })) });
          if (!result || result.ok !== true) {
            return { ok: false, reason: result?.reason || "sync_failed", delivered, queued: this.pending().length };
          }
          row.status = "synced";
          row.serverId = result.serverId || null;
          delivered += 1;
        } catch (error) {
          return { ok: false, reason: "network_unavailable", delivered, queued: this.pending().length, error: error.message };
        }
      }
      return { ok: true, delivered, queued: 0 };
    },
  };
}

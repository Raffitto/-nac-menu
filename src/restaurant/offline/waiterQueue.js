import { createOrderOutbox, loadOrderOutbox, saveOrderOutbox } from "./outbox";

const PAYMENT_ACTIONS = new Set([
  "pay",
  "recordSimulatedPayment",
  "settleSimulatedCheck",
  "recordRefund",
  "recordDrawer",
  "discountBill",
  "voidItem",
  "complimentaryItem",
  "finalizeBill",
  "splitBill",
  "approveDiscount",
]);

export function paymentMustNotQueue(action) {
  return PAYMENT_ACTIONS.has(action);
}

export function queueInterruptedOrder(storage, order) {
  if (paymentMustNotQueue(order.action)) {
    return { ok: false, reason: "offline_payment_forbidden" };
  }
  if (order.action !== "addItem") {
    return { ok: false, reason: "action_not_queueable" };
  }
  const item = Array.isArray(order.payload) ? order.payload[1] : null;
  const sessionId = Array.isArray(order.payload) ? order.payload[0] : null;
  if (!item?.clientKey || !sessionId) return { ok: false, reason: "order_incomplete" };
  const { store, outbox } = loadOrderOutbox(storage);
  const queued = outbox.enqueue({
    idempotencyKey: item.clientKey,
    branchId: order.branchId,
    tenantId: order.tenantId,
    employeeId: order.employeeId,
    tableId: order.tableId || null,
    sessionId,
    occurredAt: order.occurredAt,
    action: "addItem",
    payload: order.payload,
    lines: [{ itemId: item.itemId, quantity: item.quantity }],
  });
  if (queued.ok) saveOrderOutbox(storage, store);
  return queued;
}

export async function flushWaiterQueue(storage, { send, authorize }) {
  const { store, outbox } = loadOrderOutbox(storage);
  const result = await outbox.flush(send, authorize);
  saveOrderOutbox(storage, store);
  return result;
}

export function outboxForTest(store) {
  return createOrderOutbox(store);
}

/**
 * One cashier attempt keeps one idempotency key.
 * A later partial payment is a new attempt only after the amount or the
 * outstanding balance changes.
 */

export function nextPaymentAttempt(current, { tender, billId, amount, due } = {}, createKey = () => crypto.randomUUID()) {
  const signature = `${tender}:${billId}:${String(amount)}`;
  const balance = due == null ? "" : String(due);
  if (current?.key && current.signature === signature && current.balance === balance) return current;
  const key = `${signature}:${createKey()}`;
  return { key, signature, balance };
}

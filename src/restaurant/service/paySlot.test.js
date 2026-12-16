import { restaurantSyncIntervalMs } from "../devApi/sync";
import { HOSTED_POOL_IDLE_MS, PAYMENT_RESULT_SQL, revisionConflict, sameKeyDecision } from "../../../scripts/local-restaurant/paySlot.mjs";

test("the hosted pool outlives a cashier state poll and a manager state poll", () => {
  expect(HOSTED_POOL_IDLE_MS).toBeGreaterThan(restaurantSyncIntervalMs("cashier"));
  expect(HOSTED_POOL_IDLE_MS).toBeGreaterThan(restaurantSyncIntervalMs("manager"));
});

test("a stale pay revision conflicts before another simulated payment", () => {
  expect(revisionConflict(12, 13, "settleSimulatedCheck")).toBe(true);
  expect(revisionConflict(13, 13, "settleSimulatedCheck")).toBe(false);
  expect(revisionConflict(null, 13, "settleSimulatedCheck")).toBe(false);
  expect(revisionConflict(12, 13, "pay")).toBe(false);
});

test("a committed payment key is not treated as a new insert", () => {
  expect(PAYMENT_RESULT_SQL).toContain("p.xmin::text = txid_current()::text");
  expect(PAYMENT_RESULT_SQL).toContain("join restaurant_payments p");
});

test("the same payment key is a duplicate and a different amount is a conflict", () => {
  const stored = [{ idempotency_key: "pay:bill:1:cash:1000", method: "cash", amount_minor: 1000 }];
  expect(sameKeyDecision([{ key: "pay:bill:1:cash:1000", method: "cash", amount: 1000 }], stored)).toBe("duplicate");
  expect(sameKeyDecision([{ key: "pay:bill:1:cash:1000", method: "cash", amount: 500 }], stored)).toBe("conflict");
  expect(sameKeyDecision([{ key: "pay:bill:1:card:1000", method: "card", amount: 1000 }], stored)).toBe("proceed");
});

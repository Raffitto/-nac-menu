import { nextPaymentAttempt } from "./paymentAttempt";

test("a repeated cashier click reuses the key and a new balance starts a new payment", () => {
  let n = 0;
  const createKey = () => `k${n += 1}`;
  const first = nextPaymentAttempt(null, { tender: "card", billId: "bill-1", amount: "16.00", due: 16 }, createKey);
  const repeat = nextPaymentAttempt(first, { tender: "card", billId: "bill-1", amount: "16.00", due: 16 }, createKey);
  const changedAmount = nextPaymentAttempt(first, { tender: "card", billId: "bill-1", amount: "10.00", due: 16 }, createKey);
  const nextPartial = nextPaymentAttempt(first, { tender: "card", billId: "bill-1", amount: "10.00", due: 6 }, createKey);
  expect(repeat.key).toBe(first.key);
  expect(changedAmount.key).not.toBe(first.key);
  expect(nextPartial.key).not.toBe(changedAmount.key);
  expect(n).toBe(3);
});

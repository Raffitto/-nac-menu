import fs from "fs";
import path from "path";

test("simulated money movement stays inside authorized database functions", () => {
  const billing = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/billingRounds.sql"), "utf8");
  expect(billing).toContain("paid + p_amount_minor > due then raise exception 'overpayment'");
  expect(billing).toContain("where bill_id = bill.id and idempotency_key = p_key");
  expect(billing).toContain("raise exception 'role_forbidden'");
  expect(billing).toContain("raise exception 'refund_exceeds_payment'");
  expect(billing).toContain("if bill.status <> 'open' or bill.finalized_at is not null then raise exception 'bill_not_open'");
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  const payment = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/phase617-integrity.sql"), "utf8");
  expect(payment).toContain("from public.restaurant_bills where id = p_bill_id for update");
  expect(payment).toContain("if due < 0 or paid + p_amount_minor > due then raise exception 'overpayment'");
  expect(server).toContain('reason: "payment_not_authorized"');
  expect(server).not.toContain("sk_live_");
});
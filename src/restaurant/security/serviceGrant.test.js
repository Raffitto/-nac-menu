import { issueServiceToken, serviceGrantIssuer, signServiceGrant, verifyServiceGrant } from "./serviceGrant";

const secret = "test-grant-secret";
const claims = { employeeId: "staging-cashier", role: "cashier", branchId: "khobar", tenantId: "tenant-khobar" };

test("a service grant verifies locally without a database lookup", () => {
  const token = signServiceGrant({ ...claims, secret, now: 1_700_000_000_000, ttlSeconds: 60 });
  expect(serviceGrantIssuer(token)).toBe(true);
  const verified = verifyServiceGrant(token, { secret, now: 1_700_000_000_000 });
  expect(verified).toMatchObject({ ok: true, employeeId: "staging-cashier", role: "cashier", branchId: "khobar", tenantId: "tenant-khobar" });
});

test("a grant signed with another secret is rejected", () => {
  const token = signServiceGrant({ ...claims, secret });
  expect(verifyServiceGrant(token, { secret: "other" }).ok).toBe(false);
});

test("login keeps the opaque token when no grant secret is configured", () => {
  expect(issueServiceToken(claims, "opaque-token", {})).toBe("opaque-token");
  const token = issueServiceToken(claims, "opaque-token", { RESTAURANT_SERVICE_GRANT_SECRET: secret });
  expect(token.includes(".")).toBe(true);
  expect(verifyServiceGrant(token, { secret }).ok).toBe(true);
});

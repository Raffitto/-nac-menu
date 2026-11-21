import { devFixtureAllowed } from "./devFixture";
import { managementLoginDecision, totpCode } from "./servicePin";
import { serviceActionAllowed } from "./servicePermissions";

test("a production build cannot activate the local password login", () => {
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NODE_ENV: "production" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", CONTEXT: "production" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NETLIFY: "true" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", RESTAURANT_AUTH_MODE: "supabase" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NODE_ENV: "development" })).toBe(true);
});

test("service PIN roles cannot open management or another station's money", () => {
  expect(serviceActionAllowed("manager", "setOwnerControls")).toBe(false);
  expect(serviceActionAllowed("manager", "saveLayout")).toBe(false);
  expect(serviceActionAllowed("manager", "seatParty")).toBe(true);
  expect(serviceActionAllowed("waiter", "recordSimulatedPayment")).toBe(false);
  expect(serviceActionAllowed("waiter", "seatParty")).toBe(true);
  expect(serviceActionAllowed("kitchen", "setKitchenStatus")).toBe(true);
  expect(serviceActionAllowed("kitchen", "recordRefund")).toBe(false);
  expect(serviceActionAllowed("bar", "setItemStatus")).toBe(true);
  expect(serviceActionAllowed("cashier", "recordSimulatedPayment")).toBe(true);
  expect(serviceActionAllowed("cashier", "setKitchenStatus")).toBe(false);
  expect(serviceActionAllowed("reception", "reserve")).toBe(true);
});

test("management MFA rejects a missing, wrong, or expired code", () => {
  const at = Date.UTC(2026, 10, 21, 12, 0, 0);
  const secret = "synthetic-management-factor";
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "", mfaSecret: "" }).reason).toBe("mfa_not_enrolled");
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "000000", mfaSecret: secret, at }).reason).toBe("mfa_failed");
  const expired = totpCode(secret, at - 120 * 1000);
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: expired, mfaSecret: secret, at }).reason).toBe("mfa_failed");
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: totpCode(secret, at), mfaSecret: secret, at }).ok).toBe(true);
});

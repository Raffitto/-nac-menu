import { managementSessionAllowed, restaurantEvidence, sameTenantAndBranch, SERVICE_LIFECYCLE } from "./contracts";

test("a service PIN is not a management session and evidence stays unlabeled as revenue", () => {
  expect(managementSessionAllowed({ audience: "service", role: "manager", mfaVerified: false })).toBe(false);
  expect(managementSessionAllowed({ audience: "management", mfaVerified: false })).toBe(false);
  expect(managementSessionAllowed({ audience: "management", mfaVerified: true })).toBe(true);
  expect(managementSessionAllowed({ audience: "development" })).toBe(true);
  expect(sameTenantAndBranch(
    { tenantId: "tenant-alpha", branchId: "khobar" },
    { tenantId: "tenant-beta", branchId: "khobar" },
  ).reason).toBe("tenant_forbidden");
  const missing = restaurantEvidence({ testMode: true, branchId: "khobar" });
  expect(missing.amountMinor).toBeNull();
  expect(missing.recognizedRevenue).toBe(false);
  expect(missing.askNacReady).toBe(false);
  const simulated = restaurantEvidence({ amountMinor: 15900, occurredAt: "2026-11-21T19:30:00Z", testMode: true, catalogueItemId: "latte" });
  expect(simulated.simulated).toBe(true);
  expect(simulated.recognizedRevenue).toBe(false);
  expect(SERVICE_LIFECYCLE).toEqual(["reserved", "arrived", "seated", "ordered", "kitchen", "paid", "departed", "cleaning"]);
});

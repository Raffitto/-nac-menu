import {
  authorizeTenantRecord,
  tenantAuditEvent,
  tenantJob,
  tenantRetrievalFilter,
  tenantStorageKey,
} from "./tenantIdentity";

test("the same branch name in another tenant is denied", () => {
  const khobar = { tenantId: "tenant-alpha", branchId: "khobar" };
  const other = { tenantId: "tenant-beta", branchId: "khobar" };
  expect(authorizeTenantRecord(khobar, other).reason).toBe("tenant_forbidden");
  expect(authorizeTenantRecord({ branchId: "khobar" }, khobar).reason).toBe("tenant_required");
  expect(authorizeTenantRecord(khobar, { tenantId: "tenant-alpha", branchId: "riyadh" }).reason).toBe("branch_forbidden");
  expect(authorizeTenantRecord({ ...khobar, groupScope: true }, { tenantId: "tenant-alpha", branchId: "riyadh" }).ok).toBe(true);
  expect(tenantStorageKey("tenant-alpha", "khobar", "bills/export.xlsx")).toBe("tenant-alpha/khobar/bills/export.xlsx");
  expect(tenantJob(khobar, "close-day", { branchId: "riyadh" }).reason).toBe("branch_forbidden");
  expect(tenantRetrievalFilter(khobar, "tenant-beta").reason).toBe("tenant_forbidden");
  expect(tenantAuditEvent(khobar, "pin_accepted").event.tenantId).toBe("tenant-alpha");
});

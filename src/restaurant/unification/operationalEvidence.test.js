import { inventoryEvidence, managementFigures, readRestaurantEvidence, serviceStepAllowed } from "./operationalEvidence";

test("the service chain follows PIN permissions and does not write from Ask NAC", () => {
  expect(serviceStepAllowed("waiter", "ordered")).toBe(true);
  expect(serviceStepAllowed("waiter", "paid")).toBe(false);
  expect(serviceStepAllowed("cashier", "paid")).toBe(true);
  expect(serviceStepAllowed("kitchen", "kitchen")).toBe(true);
  expect(serviceStepAllowed("kitchen", "departed")).toBe(false);
  const records = [{
    tenantId: "tenant-alpha",
    branchId: "synthetic-62",
    sourceId: "order-item-1",
    amountMinor: 2400,
    occurredAt: "2026-11-22T09:00:00Z",
    testMode: true,
    catalogueItemId: "latte",
  }];
  const before = JSON.stringify(records);
  const read = readRestaurantEvidence(records, { tenantId: "tenant-beta", branchId: "synthetic-62" });
  expect(read.evidence).toEqual([]);
  expect(read.writes).toBe(0);
  expect(read.writable).toBe(false);
  expect(JSON.stringify(records)).toBe(before);
  const visible = readRestaurantEvidence(records, { tenantId: "tenant-alpha", branchId: "synthetic-62" });
  expect(visible.evidence[0].simulated).toBe(true);
  expect(visible.evidence[0].recognizedRevenue).toBe(false);
  expect(visible.evidence[0].askNacReady).toBe(false);
});

test("inventory evidence stays read-only and analytics do not invent revenue", () => {
  const evidence = inventoryEvidence({ orderItemId: "line-1", catalogueItemId: "latte", quantity: 2, occurredAt: "2026-11-22T09:00:00Z" });
  expect(evidence).toMatchObject({ readOnly: true, stockDeducted: false, foodicsMovement: false, recipeStatus: "recipe_not_connected", quantitiesInvented: false });
  const figures = managementFigures([
    { kind: "payment", amountMinor: 15900, testMode: true, covers: 2 },
    { kind: "payment", amountMinor: 5000, testMode: false },
    { kind: "item", amountMinor: 2400 },
    { kind: "item", amountMinor: null },
  ]);
  expect(figures.simulatedMinor).toBe(15900);
  expect(figures.collectedMinor).toBe(5000);
  expect(figures.itemSalesMinor).toBeNull();
  expect(figures.recognizedRevenueMinor).toBeNull();
  expect(figures.labels.recognizedRevenue).toBe("not_calculated");
});

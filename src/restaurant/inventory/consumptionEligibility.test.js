import {
  planEligibleKitchenConsumption,
  consumptionEligibility,
  resolveConsumptionSource,
} from "./consumptionEligibility";

test("recovered evidence and unapproved recipes cannot post stock", () => {
  expect(consumptionEligibility({ source: "recovered_evidence", recipe: { approved: true } }).eligible).toBe(false);
  expect(consumptionEligibility({ source: "unknown", recipe: { approved: true } }).blockers).toContain("consumption_source_untrusted");
  expect(resolveConsumptionSource({ approved: true })).toBe("unknown");
  expect(resolveConsumptionSource({ consumptionSource: "synthetic_approved_fixture" })).toBe("synthetic_approved_fixture");
  expect(resolveConsumptionSource({ source: "recovered_evidence" })).toBe("recovered_evidence");
  expect(planEligibleKitchenConsumption({
    source: resolveConsumptionSource({ approved: true }),
    recipe: { approved: true, catalogueItemId: "c1", versionId: "v1", lines: [{ ingredientId: "i1", quantity: "1", unit: "Gm", yieldPercent: 100 }] },
    item: { id: "o1", catalogueItemId: "c1", quantity: 1 },
    triggerStatus: "preparing",
  }).post).toBe(false);
  expect(planEligibleKitchenConsumption({
    source: "synthetic_approved_fixture",
    recipe: { approved: true, catalogueItemId: "c1", versionId: "v1", lines: [{ ingredientId: "i1", quantity: "1", unit: "Gm", yieldPercent: 100 }] },
    item: { id: "o1", catalogueItemId: "c1", quantity: 1 },
    triggerStatus: "preparing",
  }).post).toBe(true);
  expect(planEligibleKitchenConsumption({
    source: "synthetic_approved_fixture",
    recipe: { approved: true, catalogueItemId: "c1", versionId: "v1", lines: [{ ingredientId: "i1", quantity: "1", unit: "Gm", yieldPercent: 100 }] },
    item: { id: "o1", catalogueItemId: "c1", quantity: 1 },
    triggerStatus: "preparing",
    handoffRequired: true,
    handoffConfirmed: false,
  }).reason).toBe("runner_handoff_required");
});

import { actionNeedsFullSnapshot, SNAPSHOT_SQL } from "../../../scripts/local-restaurant/snapshotBundle.mjs";

test("payment allocations do not rebuild the floor snapshot", () => {
  expect(actionNeedsFullSnapshot("recordSimulatedPayment")).toBe(false);
  expect(actionNeedsFullSnapshot("finalizeBill")).toBe(false);
  expect(actionNeedsFullSnapshot("closeTable")).toBe(true);
  expect(actionNeedsFullSnapshot("addItem")).toBe(true);
});

test("the snapshot reads the optional handoff table only when it exists", () => {
  expect(SNAPSHOT_SQL).toContain("to_regclass('public.restaurant_affogato_handoffs')");
  expect(SNAPSHOT_SQL).not.toContain("from restaurant_affogato_handoffs");
});

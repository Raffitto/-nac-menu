import { actionNeedsFullSnapshot, SNAPSHOT_SQL } from "../../../scripts/local-restaurant/snapshotBundle.mjs";

test("payment allocations do not rebuild the floor snapshot", () => {
  expect(actionNeedsFullSnapshot("recordSimulatedPayment")).toBe(false);
  expect(actionNeedsFullSnapshot("finalizeBill")).toBe(false);
  expect(actionNeedsFullSnapshot("closeTable")).toBe(true);
  expect(actionNeedsFullSnapshot("addItem")).toBe(false);
  expect(actionNeedsFullSnapshot("sendItems")).toBe(false);
  expect(actionNeedsFullSnapshot("settleSimulatedCheck")).toBe(false);
  expect(actionNeedsFullSnapshot("setKitchenStatus")).toBe(false);
  expect(actionNeedsFullSnapshot("discountBill")).toBe(false);
  expect(actionNeedsFullSnapshot("voidItem")).toBe(false);
  expect(actionNeedsFullSnapshot("seatParty")).toBe(false);
});

test("cashier and waiter sends wait for the kitchen broadcast", () => {
  const fs = require("fs");
  const path = require("path");
  const server = fs.readFileSync(path.resolve("scripts/local-restaurant/server.mjs"), "utf8");
  expect(server).toContain('broadcast: ["openWalkIn", "addItem", "sendItems", "setKitchenStatus", "seatParty", "recordSimulatedPayment", "settleSimulatedCheck"]');
  expect(server).toContain("return saved?.ok ? { ...saved, patch: itemPatch } : saved;");
  expect(server).toContain("await billSlice(");
});

test("the snapshot reads the optional handoff table only when it exists", () => {
  expect(SNAPSHOT_SQL).toContain("to_regclass('public.restaurant_affogato_handoffs')");
  expect(SNAPSHOT_SQL).not.toContain("from restaurant_affogato_handoffs");
});

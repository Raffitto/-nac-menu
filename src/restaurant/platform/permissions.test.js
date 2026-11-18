import { dutyAllows, grantAllows } from "./permissions";

test("financial recording follows the cashier and manager grant", () => {
  expect(grantAllows("cashier", "bill_read")).toBe(true);
  expect(grantAllows("waiter", "bill_read")).toBe(false);
  expect(grantAllows("waiter", "unknown")).toBe(false);
});

test("one employee can hold more than one duty", () => {
  expect(dutyAllows(["waiter", "manager"], "service_monitor")).toBe(true);
  expect(dutyAllows(["waiter"], "turnover_release")).toBe(false);
  expect(dutyAllows(["cleaner"], "checklist_complete")).toBe(true);
});

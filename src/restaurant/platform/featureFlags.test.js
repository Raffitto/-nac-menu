import { flagEnabled } from "./featureFlags";

test("production defaults stay off and a branch override is explicit", () => {
  expect(flagEnabled("guest_payments", null)).toBe(false);
  expect(flagEnabled("guest_payments", false)).toBe(false);
  expect(flagEnabled("service_monitoring", true)).toBe(true);
  expect(flagEnabled("not_a_flag", true)).toBe(false);
});

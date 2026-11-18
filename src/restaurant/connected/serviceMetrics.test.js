import { averageSeconds, escalationLevel, pairSeconds, paymentRejectionAudited, stationClass } from "./serviceMetrics";

test("a rejected payment reason is auditable and a network failure is not", () => {
  expect(paymentRejectionAudited("overpayment")).toBe(true);
  expect(paymentRejectionAudited("service_unavailable")).toBe(false);
});

test("stations without a name are not treated as food", () => {
  expect(stationClass("", "")).toBe("unassigned");
  expect(stationClass("bar", "Bar")).toBe("drink");
  expect(stationClass("grill", "Grill")).toBe("food");
});

test("averages ignore missing samples and do not become zero", () => {
  expect(averageSeconds([null, undefined])).toEqual({ averageSeconds: null, samples: 0 });
  expect(averageSeconds([10, 30])).toEqual({ averageSeconds: 20, samples: 2 });
});

test("collection escalates by age and stops when the dish is collected", () => {
  const policy = { ready_collect: 180, escalate_supervisor: 300, escalate_manager: 600 };
  expect(escalationLevel(60, policy, false)).toBe(null);
  expect(escalationLevel(200, policy, false)).toBe("watch");
  expect(escalationLevel(300, policy, false)).toBe("supervisor");
  expect(escalationLevel(600, policy, false)).toBe("manager");
  expect(escalationLevel(600, policy, true)).toBe(null);
});

test("a duration needs both timestamps", () => {
  expect(pairSeconds(null, "2026-11-18T12:00:00Z")).toBe(null);
  expect(pairSeconds("2026-11-18T12:00:00Z", "2026-11-18T12:02:00Z")).toBe(120);
});

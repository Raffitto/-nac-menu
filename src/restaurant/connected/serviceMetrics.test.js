import {
  averageSeconds,
  courseGaps,
  escalationLevel,
  monitorInterval,
  pairSeconds,
  paymentRejectionAudited,
  pushEndpointAllowed,
  recordedCourse,
  shouldNotifyAfterBaseline,
  stationClass,
  tableLifecycle,
} from "./serviceMetrics";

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

test("historical conditions stay silent after the monitoring baseline", () => {
  expect(shouldNotifyAfterBaseline("2026-11-18T12:00:00Z", "2026-11-18T11:00:00Z", true)).toBe(false);
  expect(shouldNotifyAfterBaseline("2026-11-18T12:00:00Z", "2026-11-18T12:05:00Z", true)).toBe(true);
  expect(shouldNotifyAfterBaseline(null, "2026-11-18T11:00:00Z", false)).toBe(false);
  expect(recordedCourse("  Mains ")).toBe("Mains");
  expect(recordedCourse("")).toBe(null);
});

test("incomplete courses use recorded assignments only", () => {
  expect(courseGaps([{ course: "Mains", courseSource: null, status: "queued" }]).status).toBe("not_recorded");
  const gaps = courseGaps([
    { course: "Mains", courseSource: "recorded", status: "served", sessionId: "s", statusAt: "2026-11-18T12:00:00Z" },
    { course: "Mains", courseSource: "recorded", status: "ready", sessionId: "s", statusAt: "2026-11-18T12:02:00Z" },
  ]);
  expect(gaps.incomplete).toHaveLength(1);
  expect(monitorInterval(10)).toBe(null);
  expect(monitorInterval(60)).toBe(60);
  expect(pushEndpointAllowed("http://127.0.0.1/push")).toBe(false);
  expect(pushEndpointAllowed("https://example.test/push")).toBe(true);
  expect(tableLifecycle({ sessionStatus: "open", itemCount: 2 })).toBe("Dining");
  expect(tableLifecycle({ hold: "cleaning" })).toBe("Cleaning");
});

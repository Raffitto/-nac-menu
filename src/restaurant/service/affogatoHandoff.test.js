import {
  affogatoNeedsRunnerHandoff,
  canAdvanceAffogatoStage,
  preparationLabelWithHandoff,
  recordAffogatoHandoff,
} from "./affogatoHandoff";

test("Bar cannot start Affogato before a runner handoff", () => {
  const stages = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "waiting" },
  ];
  expect(preparationLabelWithHandoff(stages, null)).toBe("Waiting for runner handoff");
  expect(affogatoNeedsRunnerHandoff(stages, null)).toBe(true);
  expect(affogatoNeedsRunnerHandoff([
    { station: "kitchen", status: "preparing" },
    { station: "bar", status: "waiting" },
  ], null)).toBe(false);
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista" }).reason).toBe("runner_handoff_required");
  expect(recordAffogatoHandoff({ orderItemId: "1", role: "barista" }).ok).toBe(false);
  const handoff = recordAffogatoHandoff({ orderItemId: "1", role: "runner" });
  expect(handoff.handoff.confirmed).toBe(true);
  expect(affogatoNeedsRunnerHandoff(stages, handoff.handoff)).toBe(false);
  expect(preparationLabelWithHandoff(stages, handoff.handoff)).toBe("Ready for Bar");
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista", handoffConfirmed: true }).ok).toBe(true);
  const cancelled = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "cancelled" },
  ];
  expect(affogatoNeedsRunnerHandoff(cancelled, null)).toBe(false);
  expect(preparationLabelWithHandoff(cancelled, null)).toBe("Cancelled");
  expect(canAdvanceAffogatoStage({ stages: cancelled, nextStation: "bar", role: "barista", handoffConfirmed: true })).toEqual({
    ok: false,
    reason: "item_not_found",
  });
});

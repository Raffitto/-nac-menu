import { canAdvanceAffogatoStage, preparationLabelWithHandoff, recordAffogatoHandoff } from "./affogatoHandoff";

test("Bar cannot start Affogato before a runner handoff", () => {
  const stages = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "waiting" },
  ];
  expect(preparationLabelWithHandoff(stages, null)).toBe("Waiting for runner handoff");
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista" }).reason).toBe("runner_handoff_required");
  expect(recordAffogatoHandoff({ orderItemId: "1", role: "barista" }).ok).toBe(false);
  const handoff = recordAffogatoHandoff({ orderItemId: "1", role: "runner" });
  expect(handoff.handoff.confirmed).toBe(true);
  expect(preparationLabelWithHandoff(stages, handoff.handoff)).toBe("Ready for Bar");
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista", handoffConfirmed: true }).ok).toBe(true);
});

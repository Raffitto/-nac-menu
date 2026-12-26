import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAffogatoHandoffStore, handoffFromDbRow } from "./affogatoHandoffStore";
import { canAdvanceAffogatoStage } from "./affogatoHandoff";

const dir = mkdtempSync(join(tmpdir(), "nac-handoff-"));
const store = createAffogatoHandoffStore(join(dir, "handoffs.json"));

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("handoff is idempotent and required before Bar", () => {
  const first = store.confirm({ orderItemId: "item-1", role: "runner" });
  const second = store.confirm({ orderItemId: "item-1", role: "runner" });
  expect(first.ok).toBe(true);
  expect(first.idempotent).toBe(false);
  expect(second.idempotent).toBe(true);
  const stages = [
    { station: "kitchen", status: "complete" },
    { station: "bar", status: "waiting" },
  ];
  expect(canAdvanceAffogatoStage({ stages, nextStation: "bar", role: "barista", handoffConfirmed: false }).ok).toBe(false);
  expect(canAdvanceAffogatoStage({
    stages,
    nextStation: "bar",
    role: "barista",
    handoffConfirmed: store.get("item-1").confirmed,
  }).ok).toBe(true);
  expect(handoffFromDbRow({
    order_item_id: "item-1",
    confirmed: true,
    confirmed_by_role: "runner",
    confirmed_at: "2026-12-02T00:00:00.000Z",
    event: "kitchen_to_bar_runner_handoff",
  })).toMatchObject({ orderItemId: "item-1", confirmed: true, confirmedByRole: "runner" });
});

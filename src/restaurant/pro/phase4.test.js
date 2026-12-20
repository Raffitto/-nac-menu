import {
  mergePlan,
  repeatChoice,
  serviceStep,
  settingDecision,
  timeChangeAllowed,
  verifiedSeatChange,
} from "./phase4";

test("a reservation move needs a recorded duration and refuses a conflict", () => {
  const reservation = { id: "a", status: "booked", date: "2026-11-20", time: "19:00", tableId: "t1", durationMinutes: 90 };
  const other = { id: "b", status: "booked", date: "2026-11-20", time: "19:30", tableId: "t1", durationMinutes: 90 };
  expect(timeChangeAllowed({ reservation: { ...reservation, durationMinutes: null }, nextTime: "18:00" }).reason).toBe("duration_required");
  expect(timeChangeAllowed({ reservation, nextTime: "19:15", others: [other] }).reason).toBe("table_conflict");
  expect(timeChangeAllowed({ reservation, nextTime: "17:00", others: [other] }).ok).toBe(true);
  expect(verifiedSeatChange({ seats: 4 }).copiesOperationalEstimate).toBe(false);
});

test("collection and delivery cannot repeat or skip the ready item", () => {
  expect(serviceStep({ status: "preparing", step: "collect" }).reason).toBe("not_ready");
  expect(serviceStep({ status: "ready", step: "collect" })).toMatchObject({ markCollected: true, financialWrites: 0 });
  expect(serviceStep({ status: "ready", collectedAt: "t", step: "collect" }).reason).toBe("already_collected");
  expect(serviceStep({ status: "ready", step: "deliver" }).reason).toBe("collection_required");
  expect(serviceStep({ status: "ready", collectedAt: "t", step: "deliver" })).toMatchObject({ nextStatus: "served", financialWrites: 0 });
  expect(serviceStep({ status: "served", collectedAt: "t", deliveredAt: "t", step: "deliver" }).reason).toBe("already_delivered");
  expect(serviceStep({ status: "ready", collectedAt: "t", finalized: true, step: "deliver" }).reason).toBe("bill_finalized");
});

test("expediter steps move status without a charge and recall returns to the queue", () => {
  expect(serviceStep({ status: "queued", step: "accept" })).toMatchObject({ nextStatus: "accepted", financialWrites: 0 });
  expect(serviceStep({ status: "queued", step: "prepare" }).reason).toBe("prepare_not_allowed");
  expect(serviceStep({ status: "accepted", step: "prepare" })).toMatchObject({ nextStatus: "preparing", financialWrites: 0 });
  expect(serviceStep({ status: "preparing", step: "ready" })).toMatchObject({ nextStatus: "ready", financialWrites: 0 });
  expect(serviceStep({ status: "ready", step: "ready" }).reason).toBe("ready_not_allowed");
  expect(serviceStep({ status: "preparing", step: "recall" })).toMatchObject({ nextStatus: "queued", financialWrites: 0 });
  expect(serviceStep({ status: "ready", collectedAt: "t", step: "recall" }).reason).toBe("recall_not_allowed");
  expect(serviceStep({ status: "accepted", finalized: true, step: "recall" }).reason).toBe("bill_finalized");
  expect(serviceStep({ status: "ready", step: "remake" })).toMatchObject({ amountMinor: 0, createsRevenue: false, financialWrites: 0 });
  expect(serviceStep({ status: "queued", step: "queued" }).reason).toBe("step_invalid");
});

test("a merge retires one profile and a price change waits for a decision", () => {
  expect(mergePlan({ keeper: { id: "a", branchId: "khobar" }, duplicate: { id: "b", branchId: "khobar" } })).toMatchObject({
    financialWrites: 0,
    retireDuplicate: true,
  });
  expect(settingDecision("tax_rate").reason).toBe("tax_change_not_effective_dated");
  expect(settingDecision("brand").writes).toBe(0);
  expect(repeatChoice({ ok: false, reason: "price_changed", previousUnit: 79, currentUnit: 82 }).needsDecision).toBe(true);
});

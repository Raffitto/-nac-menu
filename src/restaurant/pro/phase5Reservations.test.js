import { KHOBAR_TABLES } from "../layouts/khobarFloor";
import {
  guestFactPayload,
  isVipArrival,
  mergePayload,
  planDurationEdit,
  planTimeDrop,
  priorityDecision,
  reservationSourceDraft,
  servicePeriodDraft,
  timelineSlots,
  verifiedSeatSubmission,
  waitlistWithPriority,
} from "./phase5Reservations";

const booked = {
  id: "a",
  status: "booked",
  date: "2026-11-20",
  time: "19:00",
  tableId: "t1",
  durationMinutes: 90,
};

test("a time drop uses the saved duration and refuses a seated party", () => {
  const other = { id: "b", status: "booked", date: "2026-11-20", time: "19:30", tableId: "t1", durationMinutes: 90 };
  expect(planTimeDrop({ reservation: { ...booked, durationMinutes: null }, nextTime: "18:00", others: [other] }).reason).toBe("duration_required");
  expect(planTimeDrop({ reservation: booked, nextTime: "19:15", others: [other] }).reason).toBe("table_conflict");
  expect(planTimeDrop({ reservation: booked, nextTime: "17:00", others: [other] })).toMatchObject({ ok: true, durationMinutes: 90 });
  expect(planTimeDrop({ reservation: { ...booked, status: "seated" }, nextTime: "17:00" }).reason).toBe("reservation_not_adjustable");
  expect(planDurationEdit({ reservation: booked, durationMinutes: 120, others: [other] }).reason).toBe("table_conflict");
  expect(timelineSlots({ start: "19:00", end: "19:30" })).toEqual(["19:00", "19:15", "19:30"]);
});

test("vip, source, period, priority, and verified seats stay explicit", () => {
  expect(isVipArrival({ status: "arrived" }, { vip: true })).toBe(true);
  expect(isVipArrival({ status: "booked" }, { vip: true })).toBe(false);
  expect(isVipArrival({ status: "arrived" }, { vip: false })).toBe(false);
  expect(reservationSourceDraft("").reason).toBe("source_required");
  expect(reservationSourceDraft("phone").source).toBe("phone");
  expect(servicePeriodDraft({ name: "  ", startsAt: "17:00", endsAt: "23:00" }).seeded).toBe(false);
  expect(servicePeriodDraft({ name: "Dinner", startsAt: "17:00", endsAt: "23:00", active: true })).toMatchObject({
    name: "Dinner",
    active: true,
    seeded: false,
  });
  expect(priorityDecision(0)).toMatchObject({ priority: 0, reordered: false });
  expect(priorityDecision(null).priority).toBeNull();
  const rows = waitlistWithPriority(
    [{ id: "first", name: "Zara" }, { id: "second", name: "Amir" }],
    { second: 1 },
  );
  expect(rows.map((row) => row.name)).toEqual(["Zara", "Amir"]);
  expect(rows[0].priority).toBeNull();
  expect(rows[1].priority).toBe(1);
  const operational = verifiedSeatSubmission({ role: "manager", typed: "" });
  expect(operational.copiesOperationalEstimate).toBe(false);
  expect(operational.ok).toBe(false);
  expect(verifiedSeatSubmission({ role: "host", typed: "4" }).reason).toBe("capacity_restricted");
  expect(verifiedSeatSubmission({ role: "manager", typed: "6" })).toMatchObject({ seats: 6, copiesOperationalEstimate: false });
});

test("guest edits keep management notes and merges off the waiter and the host", () => {
  const host = guestFactPayload({
    guestId: "g1",
    role: "host",
    fields: { allergies: "sesame", managementNotes: "private", vip: true },
  });
  expect(host.body.allergies).toBe("sesame");
  expect(host.body.managementNotes).toBeUndefined();
  expect(host.body.vip).toBe("true");
  expect(guestFactPayload({ guestId: "g1", role: "waiter", fields: {} }).reason).toBe("guest_profile_restricted");
  expect(guestFactPayload({
    guestId: "g1",
    role: "manager",
    fields: { managementNotes: "private", serviceRecovery: "replaced the dish" },
  }).body.managementNotes).toBe("private");
  expect(mergePayload({ role: "host", keeperId: "a", duplicateId: "b" })).toMatchObject({
    reason: "merge_not_authorized",
    rewritesPayments: false,
  });
  expect(mergePayload({ role: "manager", keeperId: "a", duplicateId: "b" }).body.action).toBe("mergeGuests");
});

test("the photographed Khobar floor is unchanged and has no verified seats", () => {
  expect(KHOBAR_TABLES.find((table) => table.label === "22")).toMatchObject({ x: 52, y: 54 });
  expect(KHOBAR_TABLES.some((table) => Object.prototype.hasOwnProperty.call(table, "verified_seats"))).toBe(false);
});

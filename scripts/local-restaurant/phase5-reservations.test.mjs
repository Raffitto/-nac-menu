import assert from "node:assert/strict";
import test from "node:test";
import { handlePhase2 } from "./phase2.mjs";
import { handlePhase4 } from "./phase4.mjs";
import { handlePhase5Reservations } from "./phase5-reservations.mjs";

const host = { role: "host", branchId: "khobar", email: "host.khobar@nac.test" };
const manager = { role: "manager", branchId: "khobar", email: "manager.khobar@nac.test" };

function publicRow(row) {
  return {
    id: row.id,
    status: row.status,
    table_id: row.table_id,
    service_date: row.service_date,
    service_time: row.service_time,
    duration_minutes: row.duration_minutes,
  };
}

function memory(seed) {
  const reservations = seed.reservations.map((row) => ({ ...row }));
  const waitlist = (seed.waitlist || []).map((row) => ({ ...row }));
  const payments = (seed.payments || []).map((row) => ({ ...row }));
  const changes = [];
  const periods = [];
  const calls = [];
  return {
    reservations,
    waitlist,
    payments,
    changes,
    periods,
    calls,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      const lower = text.toLowerCase();
      calls.push(lower);
      if (lower.includes("restaurant_payments")) throw new Error("payments rewritten");
      if (lower.startsWith("select id, service_time, duration_minutes")) {
        const row = reservations.find((item) => item.id === params[0] && item.branch_id === params[1]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (lower.includes("from restaurant_reservations where id = $1 and branch_id = $2") && lower.includes("status")) {
        const row = reservations.find((item) => item.id === params[0] && item.branch_id === params[1]);
        return { rows: row ? [publicRow(row)] : [] };
      }
      if (lower.includes("id <>")) {
        return {
          rows: reservations
            .filter((item) => item.branch_id === params[0] && item.table_id === params[1] && item.id !== params[2])
            .map(publicRow),
        };
      }
      if (lower.startsWith("update restaurant_reservations set service_time")) {
        const row = reservations.find((item) => item.id === params[0] && item.branch_id === params[1]);
        if (!row) return { rowCount: 0, rows: [] };
        row.service_time = params[2];
        row.duration_minutes = params[3];
        return { rowCount: 1, rows: [] };
      }
      if (lower.startsWith("select public.restaurant_audit")) {
        changes.push({ audit: params[1], entity: params[2], detail: params[3] });
        return { rows: [], rowCount: 1 };
      }
      if (lower.startsWith("insert into restaurant_reservation_changes")) {
        changes.push({ branch: params[1], reservation: params[2], field: params[3], previous: params[4], next: params[5] });
        return { rowCount: 1, rows: [] };
      }
      if (lower.startsWith("select id, source from restaurant_reservations")) {
        const row = reservations.find((item) => item.id === params[0] && item.branch_id === params[1]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (lower.startsWith("update restaurant_reservations set source")) {
        const row = reservations.find((item) => item.id === params[0] && item.branch_id === params[1]);
        if (!row) return { rowCount: 0, rows: [] };
        row.source = params[2];
        return { rowCount: 1, rows: [row] };
      }
      if (lower.startsWith("insert into restaurant_service_periods")) {
        periods.push({ id: params[0], branch_id: params[1], name: params[2], starts_at: params[3], ends_at: params[4], active: params[5] });
        return { rowCount: 1, rows: [] };
      }
      if (lower.startsWith("update restaurant_waitlist")) {
        const row = waitlist.find((item) => item.id === params[0] && item.branch_id === params[1] && item.status === "waiting");
        if (!row) return { rowCount: 0, rows: [] };
        row.priority = params[2];
        return { rowCount: 1, rows: [{ id: row.id, priority: row.priority }] };
      }
      if (lower.includes("from restaurant_reservations r")) {
        return {
          rows: reservations.filter((item) => item.branch_id === params[0]).map((item) => ({
            id: item.id,
            status: item.status,
            service_time: item.service_time,
            duration_minutes: item.duration_minutes,
            source: item.source,
            table_id: item.table_id,
            service_date: item.service_date,
            vip: item.vip === true,
            guest_name: item.guest_name,
          })),
        };
      }
      if (lower.includes("from restaurant_service_periods")) return { rows: periods.filter((item) => item.branch_id === params[0]) };
      if (lower.includes("from restaurant_waitlist")) {
        assert.equal(lower.includes("order by created_at"), true);
        assert.equal(lower.includes("order by priority"), false);
        return { rows: waitlist.filter((item) => item.branch_id === params[0] && item.status === "waiting") };
      }
      if (lower.includes("from restaurant_tables")) return { rows: [] };
      throw new Error(`unhandled ${text}`);
    },
  };
}

function reservation(overrides) {
  return {
    id: "res-a",
    branch_id: "khobar",
    status: "booked",
    table_id: "t1",
    service_date: "2026-11-20",
    service_time: "19:00",
    duration_minutes: 90,
    source: null,
    vip: false,
    guest_name: "Hana",
    ...overrides,
  };
}

test("changeReservation refuses a missing duration and a saved overlap", async () => {
  const db = memory({
    reservations: [
      reservation({ duration_minutes: null }),
      reservation({ id: "res-b", service_time: "19:30" }),
    ],
    payments: [{ id: "pay-1", bill_id: "bill-1", amount_minor: 1800 }],
  });
  const missing = await handlePhase4(db, host, { action: "changeReservation", reservationId: "res-a", time: "18:00", durationMinutes: undefined });
  assert.equal(missing.reason, "duration_required");
  assert.equal(db.changes.length, 0);
  db.reservations[0].duration_minutes = 90;
  const conflict = await handlePhase4(db, host, { action: "changeReservation", reservationId: "res-a", time: "19:15", durationMinutes: 90 });
  assert.equal(conflict.reason, "table_conflict");
  assert.equal(db.reservations[0].service_time, "19:00");
  assert.equal(db.payments[0].bill_id, "bill-1");
  const seated = await handlePhase4(db, host, { action: "changeReservation", reservationId: "res-a", time: "17:00", durationMinutes: 90 });
  db.reservations[0].status = "seated";
  const locked = await handlePhase4(db, host, { action: "changeReservation", reservationId: "res-a", time: "17:00", durationMinutes: 90 });
  assert.equal(seated.ok, true);
  assert.equal(locked.reason, "reservation_not_adjustable");
});

test("duration, source, period, and priority writes stay on the staff branch", async () => {
  const db = memory({
    reservations: [
      reservation({ duration_minutes: null }),
      reservation({ id: "res-b", service_time: "21:00", duration_minutes: 60, source: null }),
      reservation({ id: "res-ry", branch_id: "riyadh", service_time: "19:00" }),
    ],
    waitlist: [
      { id: "wait-zara", branch_id: "khobar", name: "Zara", status: "waiting", priority: null, created_at: "2026-11-19T10:00:00Z" },
      { id: "wait-amir", branch_id: "khobar", name: "Amir", status: "waiting", priority: null, created_at: "2026-11-19T10:05:00Z" },
    ],
    payments: [{ id: "pay-1", bill_id: "bill-9", amount_minor: 0 }],
  });
  assert.equal(await handlePhase5Reservations(db, host, { action: "notAnAction" }), null);
  const denied = await handlePhase5Reservations(db, { ...host, role: "waiter" }, { action: "saveReservationDuration", reservationId: "res-a", durationMinutes: 90 });
  assert.equal(denied.reason, "reservation_restricted");
  const otherBranch = await handlePhase5Reservations(db, host, { action: "saveReservationDuration", reservationId: "res-ry", time: "18:00", durationMinutes: 60 });
  assert.equal(otherBranch.reason, "reservation_not_recorded");
  const saved = await handlePhase5Reservations(db, host, { action: "saveReservationDuration", reservationId: "res-a", time: "19:00", durationMinutes: 75 });
  assert.equal(saved.ok, true);
  assert.equal(saved.durationAudit, "recorded");
  assert.equal(db.reservations[0].duration_minutes, 75);
  assert.equal(db.changes.some((row) => row.field === "duration_minutes" && row.previous === null && row.next === "75"), true);
  const source = await handlePhase5Reservations(db, host, { action: "setReservationSource", reservationId: "res-a", source: "phone" });
  assert.equal(source.backfilled, 0);
  assert.equal(db.reservations[0].source, "phone");
  assert.equal(db.reservations[1].source, null);
  const period = await handlePhase5Reservations(db, host, { action: "createServicePeriod", name: "Dinner", startsAt: "17:00", endsAt: "23:00", active: false });
  assert.equal(period.seeded, false);
  assert.equal(db.periods.length, 1);
  assert.equal(db.periods[0].branch_id, "khobar");
  const priority = await handlePhase5Reservations(db, host, { action: "setWaitlistPriority", id: "wait-amir", priority: 0 });
  assert.equal(priority.priority, 0);
  assert.equal(priority.reordered, false);
  assert.equal(db.waitlist[0].priority, null);
  assert.equal(db.waitlist[1].priority, 0);
  const board = await handlePhase5Reservations(db, host, { action: "reservationBoard" });
  assert.equal(board.reservations.find((row) => row.id === "res-b").durationMinutes, 60);
  assert.equal(board.reservations.some((row) => row.id === "res-ry"), false);
  assert.equal(board.waitlist.map((row) => row.id).join(), "wait-zara,wait-amir");
  assert.equal(db.payments[0].amount_minor, 0);
  assert.equal(db.payments[0].bill_id, "bill-9");
});

test("merging synthetic guests reassigns reservations and leaves payments on their bills", async () => {
  const keeper = "11111111-1111-4111-8111-111111111111";
  const duplicate = "22222222-2222-4222-8222-222222222222";
  const reservations = [
    { id: "res-1", guest_id: duplicate, branch_id: "khobar" },
    { id: "res-2", guest_id: duplicate, branch_id: "riyadh" },
  ];
  const guests = [
    { id: keeper, branch_id: "khobar", retired_at: null, merged_into: null },
    { id: duplicate, branch_id: "khobar", retired_at: null, merged_into: null },
  ];
  const payments = [{ id: "pay-1", bill_id: "bill-1", amount_minor: 2500 }];
  const client = {
    async query(sql, params) {
      const text = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (text.includes("restaurant_payments")) throw new Error("payments rewritten");
      if (text.startsWith("select id, branch_id, retired_at")) {
        return { rows: guests.filter((row) => row.branch_id === params[0] && params[1].includes(row.id)) };
      }
      if (text.startsWith("update restaurant_reservations set guest_id")) {
        let count = 0;
        reservations.forEach((row) => {
          if (row.guest_id === params[1] && row.branch_id === params[2]) {
            row.guest_id = params[0];
            count += 1;
          }
        });
        return { rowCount: count };
      }
      if (text.startsWith("update restaurant_guests")) {
        const row = guests.find((item) => item.id === params[1] && item.branch_id === params[2] && !item.retired_at);
        row.retired_at = "now";
        row.merged_into = params[0];
        return { rowCount: 1 };
      }
      if (text.startsWith("insert into restaurant_guest_merges")) return { rowCount: 1 };
      throw new Error(text);
    },
  };
  const result = await handlePhase2(client, manager, { action: "mergeGuests", keeperId: keeper, duplicateId: duplicate });
  assert.equal(result.ok, true);
  assert.equal(result.financialWrites, 0);
  assert.equal(result.reassignedReservations, 1);
  assert.equal(reservations[0].guest_id, keeper);
  assert.equal(reservations[1].guest_id, duplicate);
  assert.equal(guests[1].merged_into, keeper);
  assert.equal(payments[0].bill_id, "bill-1");
  assert.equal(payments[0].amount_minor, 2500);
  assert.equal(await handlePhase5Reservations(client, manager, { action: "mergeGuests", keeperId: keeper, duplicateId: duplicate }), null);
});

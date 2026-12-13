import { randomBytes } from "node:crypto";
import { handlePhase4 } from "./phase4.mjs";
import {
  priorityDecision,
  reservationSourceDraft,
  servicePeriodDraft,
} from "../../src/restaurant/pro/phase5Reservations.js";

const MANAGER = new Set(["manager", "administrator"]);
const HOST = new Set(["manager", "administrator", "host"]);

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

function integerOrNull(value) {
  if (Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

async function audit(client, branchId, reservationId, field, previous, next, email) {
  await client.query(
    `insert into restaurant_reservation_changes
      (id, branch_id, reservation_id, field_name, previous_value, next_value, actor_email)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [`chg-${randomBytes(6).toString("hex")}`, branchId, reservationId, field, previous, next, email],
  );
}

export async function handlePhase5Reservations(client, session, body) {
  if (!body || typeof body.action !== "string") return null;
  const role = session?.role;
  const branchId = session?.branchId;
  if (body.action === "reservationBoard") {
    if (!branchId) return { ok: false, reason: "branch_required", writes: 0 };
    const reservations = (await client.query(
      `select r.id, r.status, r.service_time, r.duration_minutes, r.source, r.table_id,
              to_char(r.service_date, 'YYYY-MM-DD') as service_date, g.vip, g.name as guest_name
       from restaurant_reservations r
       left join restaurant_guests g on g.id = r.guest_id and g.branch_id = r.branch_id
       where r.branch_id = $1
       order by r.service_time nulls last`,
      [branchId],
    )).rows;
    const periods = (await client.query(
      `select id, name, starts_at, ends_at, active
       from restaurant_service_periods where branch_id = $1
       order by starts_at, name`,
      [branchId],
    )).rows;
    const waitlist = (await client.query(
      `select id, name, party_size, status, estimate_note, priority
       from restaurant_waitlist
       where branch_id = $1 and status = 'waiting'
       order by created_at`,
      [branchId],
    )).rows;
    const tables = (await client.query(
      `select id, label, verified_seats
       from restaurant_tables where branch_id = $1 and active = true
       order by label`,
      [branchId],
    )).rows;
    return {
      ok: true,
      writes: 0,
      financialWrites: 0,
      reservations: reservations.map((row) => ({
        id: row.id,
        status: row.status,
        date: row.service_date,
        time: row.service_time,
        tableId: row.table_id,
        durationMinutes: integerOrNull(row.duration_minutes),
        source: row.source || null,
        vip: row.vip === true,
        guestName: row.guest_name || null,
      })),
      periods: periods.map((row) => ({
        id: row.id,
        name: row.name,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        active: row.active === true,
      })),
      waitlist: waitlist.map((row) => ({
        id: row.id,
        name: row.name,
        partySize: row.party_size,
        status: row.status,
        estimateNote: row.estimate_note || null,
        priority: integerOrNull(row.priority),
      })),
      tables: tables.map((row) => ({
        id: row.id,
        label: row.label,
        verifiedSeats: integerOrNull(row.verified_seats),
      })),
    };
  }
  if (body.action === "saveReservationDuration") {
    if (!HOST.has(role)) return { ok: false, reason: "reservation_restricted", writes: 0, financialWrites: 0 };
    if (!branchId) return { ok: false, reason: "branch_required", writes: 0, financialWrites: 0 };
    const current = (await client.query(
      `select id, service_time, duration_minutes
       from restaurant_reservations where id = $1 and branch_id = $2`,
      [body.reservationId, branchId],
    )).rows[0];
    if (!current) return { ok: false, reason: "reservation_not_recorded", writes: 0, financialWrites: 0 };
    const previous = integerOrNull(current.duration_minutes);
    const result = await handlePhase4(client, session, {
      action: "changeReservation",
      reservationId: current.id,
      time: clean(body.time, 5) || current.service_time,
      durationMinutes: body.durationMinutes,
    });
    if (!result?.ok) return { ...result, financialWrites: result.financialWrites ?? 0 };
    if (previous !== result.durationMinutes) {
      await audit(
        client,
        branchId,
        current.id,
        "duration_minutes",
        previous == null ? null : String(previous),
        String(result.durationMinutes),
        session.email,
      );
    }
    return {
      ...result,
      durationAudit: previous !== result.durationMinutes ? "recorded" : "unchanged",
      financialWrites: 0,
    };
  }
  if (body.action === "setReservationSource") {
    if (!HOST.has(role)) return { ok: false, reason: "reservation_restricted", writes: 0, financialWrites: 0 };
    if (!branchId) return { ok: false, reason: "branch_required", writes: 0, financialWrites: 0 };
    const decision = reservationSourceDraft(body.source);
    if (!decision.ok) return decision;
    const current = (await client.query(
      `select id, source from restaurant_reservations where id = $1 and branch_id = $2`,
      [body.reservationId, branchId],
    )).rows[0];
    if (!current) return { ok: false, reason: "reservation_not_recorded", writes: 0, financialWrites: 0 };
    const updated = await client.query(
      `update restaurant_reservations set source = $3 where id = $1 and branch_id = $2 returning id`,
      [current.id, branchId, decision.source],
    );
    if (!updated.rowCount) return { ok: false, reason: "reservation_not_recorded", writes: 0, financialWrites: 0 };
    await audit(client, branchId, current.id, "source", current.source, decision.source, session.email);
    await client.query(
      "select public.restaurant_audit($1, 'reservation_changed', $2, $3::jsonb)",
      [branchId, current.id, JSON.stringify({
        previous_state: current.source,
        resulting_state: decision.source,
        status: "source",
      })],
    );
    return { ok: true, source: decision.source, writes: 1, financialWrites: 0, backfilled: 0 };
  }
  if (body.action === "createServicePeriod") {
    if (!HOST.has(role)) return { ok: false, reason: "period_restricted", writes: 0, financialWrites: 0 };
    if (!branchId) return { ok: false, reason: "branch_required", writes: 0, financialWrites: 0 };
    const decision = servicePeriodDraft(body);
    if (!decision.ok) return decision;
    const id = `period-${randomBytes(6).toString("hex")}`;
    await client.query(
      `insert into restaurant_service_periods (id, branch_id, name, starts_at, ends_at, active)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, branchId, decision.name, decision.startsAt, decision.endsAt, false],
    );
    return {
      ok: true,
      id,
      name: decision.name,
      startsAt: decision.startsAt,
      endsAt: decision.endsAt,
      active: false,
      seeded: false,
      writes: 1,
      financialWrites: 0,
    };
  }
  if (body.action === "setWaitlistPriority") {
    if (!HOST.has(role)) return { ok: false, reason: "waitlist_restricted", writes: 0, financialWrites: 0 };
    if (!branchId) return { ok: false, reason: "branch_required", writes: 0, financialWrites: 0 };
    const decision = priorityDecision(body.priority);
    if (!decision.ok) return decision;
    const updated = await client.query(
      `update restaurant_waitlist set priority = $3
       where id = $1 and branch_id = $2 and status = 'waiting'
       returning id, priority`,
      [body.id, branchId, decision.priority],
    );
    if (!updated.rowCount) return { ok: false, reason: "waitlist_not_recorded", reordered: false, writes: 0 };
    return {
      ok: true,
      id: updated.rows[0].id,
      priority: integerOrNull(updated.rows[0].priority),
      reordered: false,
      writes: 1,
      financialWrites: 0,
    };
  }
  return null;
}

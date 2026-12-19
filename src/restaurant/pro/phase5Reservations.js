/**
 * Phase 5 reservation and guest decisions.
 * Missing duration, source, priority, and verified seats stay missing.
 * These functions do not write and do not invent a 90 minute duration.
 */

import { timeChangeAllowed, verifiedSeatChange } from "./phase4.js";

export const RESERVATION_SOURCES = Object.freeze(["phone", "walk_in", "website", "hotel", "concierge"]);

const HOST_ROLES = new Set(["host", "manager", "administrator"]);
const MANAGER_ROLES = new Set(["manager", "administrator"]);

export function timelineSlots(shift) {
  if (!/^\d{2}:\d{2}$/.test(shift?.start || "") || !/^\d{2}:\d{2}$/.test(shift?.end || "")) return [];
  const start = clockMinutes(shift.start);
  const end = clockMinutes(shift.end);
  if (start == null || end == null || end < start) return [];
  const slots = [];
  for (let minute = start; minute <= end; minute += 15) slots.push(formatClock(minute));
  return slots;
}

export function planTimeDrop({ reservation, nextTime, others = [] } = {}) {
  if (!reservation) return { ok: false, reason: "reservation_not_recorded", writes: 0 };
  return timeChangeAllowed({
    reservation,
    nextTime,
    nextDuration: Number.isInteger(reservation.durationMinutes) ? reservation.durationMinutes : undefined,
    others,
  });
}

export function planDurationEdit({ reservation, durationMinutes, others = [] } = {}) {
  return timeChangeAllowed({
    reservation,
    nextTime: reservation?.time,
    nextDuration: durationMinutes,
    others,
  });
}

export function isVipArrival(reservation, guest) {
  return reservation?.status === "arrived" && guest?.vip === true;
}

export function reservationSourceDraft(source) {
  const text = String(source || "").trim();
  if (!RESERVATION_SOURCES.includes(text)) return { ok: false, reason: "source_required", writes: 0 };
  return { ok: true, source: text, writes: 1, financialWrites: 0 };
}

export function servicePeriodDraft({ name, startsAt, endsAt, active = false } = {}) {
  const label = String(name || "").trim();
  if (!label) return { ok: false, reason: "period_name_required", writes: 0, seeded: false };
  if (!/^\d{2}:\d{2}$/.test(startsAt || "") || !/^\d{2}:\d{2}$/.test(endsAt || "") || startsAt >= endsAt) {
    return { ok: false, reason: "period_times_required", writes: 0, seeded: false };
  }
  return {
    ok: true,
    name: label.slice(0, 80),
    startsAt,
    endsAt,
    active: active === true,
    seeded: false,
    writes: 1,
    financialWrites: 0,
  };
}

export function priorityDecision(value) {
  if (value === null) return { ok: true, priority: null, reordered: false, writes: 1, financialWrites: 0 };
  if (!Number.isInteger(value) || value < 0 || value > 99) {
    return { ok: false, reason: "priority_not_recorded", reordered: false, writes: 0 };
  }
  return { ok: true, priority: value, reordered: false, writes: 1, financialWrites: 0 };
}

export function waitlistWithPriority(rows = [], prioritiesById = {}) {
  return rows.map((row) => {
    if (!row) return row;
    if (Object.prototype.hasOwnProperty.call(prioritiesById, row.id)) {
      const priority = prioritiesById[row.id];
      return { ...row, priority: priority === undefined ? null : priority };
    }
    return { ...row, priority: row.priority === undefined ? null : row.priority };
  });
}

export function verifiedSeatSubmission({ role, typed } = {}) {
  if (!MANAGER_ROLES.has(role)) {
    return { ok: false, reason: "capacity_restricted", copiesOperationalEstimate: false, writes: 0 };
  }
  const text = String(typed ?? "").trim();
  if (!/^-?\d+$/.test(text)) {
    return { ok: false, reason: "verified_seats_required", copiesOperationalEstimate: false, writes: 0 };
  }
  return verifiedSeatChange({ seats: Number(text) });
}

export function guestFactPayload({ guestId, role, fields = {} } = {}) {
  if (!HOST_ROLES.has(role)) return { ok: false, reason: "guest_profile_restricted", writes: 0 };
  if (!guestId) return { ok: false, reason: "guest_not_recorded", writes: 0 };
  const body = {
    action: "saveGuestFacts",
    guestId,
    dietary: fields.dietary ?? "",
    allergies: fields.allergies ?? "",
    seating: fields.seating ?? "",
    vip: fields.vip === true || fields.vip === "true" ? "true" : "false",
    birthday: fields.birthday ?? "",
    anniversary: fields.anniversary ?? "",
    communication: fields.communication ?? "",
    notes: fields.notes ?? "",
    serviceRecovery: fields.serviceRecovery ?? "",
  };
  if (MANAGER_ROLES.has(role)) body.managementNotes = fields.managementNotes ?? "";
  return { ok: true, body, financialWrites: 0 };
}

export function mergePayload({ role, keeperId, duplicateId } = {}) {
  if (!MANAGER_ROLES.has(role)) return { ok: false, reason: "merge_not_authorized", financialWrites: 0, rewritesPayments: false };
  if (!keeperId || !duplicateId || keeperId === duplicateId) {
    return { ok: false, reason: "merge_target_required", financialWrites: 0, rewritesPayments: false };
  }
  return {
    ok: true,
    body: { action: "mergeGuests", keeperId, duplicateId },
    financialWrites: 0,
    rewritesPayments: false,
  };
}

export function recordedDuration(value) {
  return Number.isInteger(value) ? value : null;
}

function clockMinutes(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value || "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatClock(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

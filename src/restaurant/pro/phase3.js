/**
 * Phase 3 workspace calculations.
 * Missing capacity, cost, channel, or history stays missing.
 */

import { forecastFromObservations } from "./commercial.js";

const ACTIVE = new Set(["booked", "arrived", "seated"]);

export function paceReservations(reservations = []) {
  const hours = new Map();
  let missingTime = 0;
  let active = 0;
  reservations.forEach((row) => {
    if (!ACTIVE.has(row.status)) return;
    active += 1;
    const hour = String(row.time || "").slice(0, 2);
    if (!/^\d{2}$/.test(hour)) {
      missingTime += 1;
      return;
    }
    const key = `${hour}:00`;
    const current = hours.get(key) || { hour: key, parties: 0, covers: 0, missingCovers: 0 };
    current.parties += 1;
    if (Number.isInteger(row.partySize)) current.covers += row.partySize;
    else current.missingCovers += 1;
    hours.set(key, current);
  });
  const listed = [...hours.values()].sort((left, right) => left.hour.localeCompare(right.hour));
  const peak = listed.reduce((best, row) => (best == null || row.parties > best.parties ? row : best), null);
  return {
    definition: "Count of booked, arrived, and seated reservations grouped by the recorded clock hour.",
    hours: listed,
    active,
    missingTime,
    peakHour: peak ? peak.hour : null,
    peakStatus: peak ? "observed_mode" : "no_active_reservations",
    fabricated: false,
  };
}

export function capacityStatement(tables = []) {
  const sum = (rows) => rows.reduce((total, table) => total + table.maxSeats, 0);
  const verified = tables.filter((table) => table.capacity === "verified" && Number.isFinite(table.maxSeats));
  const operational = tables.filter((table) => table.capacity === "operational" && Number.isFinite(table.maxSeats));
  if (verified.length) {
    return { status: "verified", seats: sum(verified), tables: verified.length };
  }
  if (operational.length) {
    return { status: "operational_estimate_not_surveyed", seats: sum(operational), tables: operational.length };
  }
  return { status: "capacity_not_verified", seats: null, tables: 0 };
}

export function reservationConflicts(reservations = [], windowOf = () => null) {
  const active = reservations.filter((row) => ACTIVE.has(row.status) && row.tableId);
  const conflicts = [];
  let durationMissing = 0;
  active.forEach((row) => {
    if (!windowOf(row)) durationMissing += 1;
  });
  for (let index = 0; index < active.length; index += 1) {
    for (let other = index + 1; other < active.length; other += 1) {
      if (active[index].tableId !== active[other].tableId) continue;
      const left = windowOf(active[index]);
      const right = windowOf(active[other]);
      if (!left || !right) continue;
      if (left.start < right.end && right.start < left.end) {
        conflicts.push({ tableId: active[index].tableId, reservationIds: [active[index].id, active[other].id] });
      }
    }
  }
  return { conflicts, durationMissing, decision: "reception_decides" };
}

export function outcomeCounts(reservations = []) {
  const count = (status) => reservations.filter((row) => row.status === status).length;
  return {
    source: "restaurant_reservations.status",
    booked: count("booked"),
    arrived: count("arrived"),
    seated: count("seated"),
    cancelled: count("cancelled"),
    noShow: count("no_show"),
    completed: count("completed"),
  };
}

export function sourceCounts(reservations = []) {
  const recorded = reservations.filter((row) => row.source);
  if (!recorded.length) return { ok: false, reason: "reservation_source_not_recorded", counts: [] };
  const counts = new Map();
  recorded.forEach((row) => counts.set(row.source, (counts.get(row.source) || 0) + 1));
  return {
    ok: true,
    counts: [...counts.entries()].map(([source, count]) => ({ source, count })),
    missing: reservations.length - recorded.length,
  };
}

export function commercialSplit({ itemLines = [], payments = [], adjustments = [] } = {}) {
  let itemSalesMinor = 0;
  let missingItemAmount = 0;
  let itemCount = 0;
  itemLines.forEach((row) => {
    if (row.cancelled === true) return;
    itemCount += 1;
    if (!Number.isInteger(row.lineMinor)) {
      missingItemAmount += 1;
      return;
    }
    itemSalesMinor += row.lineMinor;
  });
  const collectedMinor = payments.reduce((sum, row) => sum + (Number.isInteger(row.amountMinor) ? row.amountMinor : 0), 0);
  const missingPayments = payments.filter((row) => !Number.isInteger(row.amountMinor)).length;
  const sumKind = (kind) => adjustments
    .filter((row) => row.kind === kind && Number.isInteger(row.amountMinor))
    .reduce((sum, row) => sum + row.amountMinor, 0);
  return {
    itemSalesMinor: missingItemAmount ? null : itemSalesMinor,
    itemSalesStatus: missingItemAmount ? "line_amount_missing" : "recorded_item_lines",
    itemCount,
    collectedMinor: missingPayments ? null : collectedMinor,
    collectedLabel: "simulated_payments_are_not_recognized_revenue",
    simulated: payments.length === 0 ? null : payments.every((row) => row.testMode !== false),
    discountMinor: sumKind("discount"),
    refundMinor: sumKind("refund"),
    complimentaryMinor: sumKind("complimentary"),
    voidCount: adjustments.filter((row) => row.kind === "void").length,
    channelStatus: "order_channel_not_recorded",
    categoryStatus: "category_not_stored_on_order_line",
    profitability: "recipe_cost_not_connected",
  };
}

export function repeatDecision({ previousUnit = null, currentUnit = null, available = true, allergenConflict = false } = {}) {
  if (available === false) return { ok: false, reason: "unavailable", staged: false };
  if (allergenConflict) return { ok: false, reason: "allergen_conflict", staged: false };
  if (!Number.isFinite(currentUnit)) return { ok: false, reason: "current_price_not_recorded", staged: false };
  if (Number.isFinite(previousUnit) && Math.round(previousUnit * 100) !== Math.round(currentUnit * 100)) {
    return { ok: false, reason: "price_changed", staged: false };
  }
  return { ok: true, staged: true, requiresSend: true, currentUnit };
}

export function draftAutomation(input = {}) {
  const name = String(input.name || "").trim().slice(0, 80);
  const action = String(input.action || "").trim();
  if (!name || !action) return { ok: false, reason: "automation_details_required", status: "inactive", financialWrites: 0 };
  if (["refund", "discount", "price_change", "complimentary", "payment"].includes(action)) {
    return { ok: false, reason: "financial_action_forbidden", status: "inactive", financialWrites: 0 };
  }
  return {
    ok: true,
    name,
    action,
    when: String(input.when || "manual").slice(0, 40),
    status: "inactive",
    financialWrites: 0,
  };
}

export function attendanceForecast(dailyCovers = []) {
  const forecast = forecastFromObservations(dailyCovers, { synthetic: false });
  return {
    ...forecast,
    subject: "reservation_covers",
    changesSchedule: false,
  };
}

export function stationWorkload(items = []) {
  const stations = new Map();
  items.forEach((item) => {
    if (!item || item.status === "cancelled" || item.status === "served") return;
    const code = item.station || "unassigned";
    const current = stations.get(code) || { station: code, items: 0 };
    current.items += 1;
    stations.set(code, current);
  });
  return [...stations.values()].sort((left, right) => right.items - left.items || left.station.localeCompare(right.station));
}

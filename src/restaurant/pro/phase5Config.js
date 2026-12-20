/**
 * Phase 5 configuration decisions.
 * These functions do not write. Brand, currency, and tax stay locked.
 * A sandbox result never counts a live task or a notification.
 */

import { settingDecision } from "./phase4.js";

export const PHASE5_TEMPLATES = Object.freeze([
  Object.freeze({ key: "vip_arrival", name: "VIP arrival", trigger: "vip_arrival", action: "notify" }),
  Object.freeze({ key: "delayed_guest_assistance", name: "Delayed guest assistance", trigger: "guest_waiting", action: "notify" }),
  Object.freeze({ key: "reservation_conflict", name: "Reservation conflict", trigger: "reservation_conflict", action: "notify" }),
  Object.freeze({ key: "overdue_cleaning", name: "Overdue cleaning", trigger: "cleaning_overdue", action: "notify" }),
  Object.freeze({ key: "cashier_variance", name: "Cashier variance", trigger: "cashier_variance", action: "notify" }),
  Object.freeze({ key: "product_unavailable", name: "Product unavailable", trigger: "product_unavailable", action: "notify" }),
]);

const FINANCIAL = new Set(["refund", "discount", "price_change", "complimentary", "payment", "tax", "void"]);
const ALLOWED_KEYS = new Set(["timezone", "language", "logo_color", "preparation_threshold_minutes", "notification_policy"]);

export function branchSettingChange(key, value) {
  const decision = settingDecision(String(key || ""));
  if (!decision.ok) return { ...decision, saved: false };
  if (key === "preparation_threshold_minutes") {
    const minutes = Number(value);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      return { ok: false, reason: "threshold_invalid", writes: 0, saved: false };
    }
    return { ok: true, key, value: minutes, writes: 1, saved: true, rewritesFinancialHistory: false };
  }
  const text = String(value ?? "").trim();
  if (!text || text.length > 80) return { ok: false, reason: "setting_value_invalid", writes: 0, saved: false };
  if (key === "logo_color" && !/^#[0-9a-fA-F]{6}$/.test(text)) {
    return { ok: false, reason: "logo_color_invalid", writes: 0, saved: false };
  }
  if (key === "timezone" && text !== "UTC" && !/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(text)) {
    return { ok: false, reason: "timezone_invalid", writes: 0, saved: false };
  }
  if (key === "language" && !/^[a-z]{2}(?:-[A-Za-z0-9]{2,8})?$/.test(text)) {
    return { ok: false, reason: "language_invalid", writes: 0, saved: false };
  }
  return { ok: true, key, value: text, writes: 1, saved: true, rewritesFinancialHistory: false };
}

export function templateDecision({ templateKey, name, action, trigger, status } = {}) {
  if (status === "active") {
    return { ok: false, reason: "owner_approval_required", status: "inactive", financialWrites: 0, writes: 0 };
  }
  const known = PHASE5_TEMPLATES.find((row) => row.key === templateKey);
  const actionKind = String(known?.action || action || "").trim();
  if (!actionKind || FINANCIAL.has(actionKind) || FINANCIAL.has(String(templateKey || ""))) {
    return { ok: false, reason: actionKind ? "financial_action_forbidden" : "template_not_recorded", status: "inactive", financialWrites: 0, writes: 0 };
  }
  const label = String(known?.name || name || "").trim().slice(0, 80);
  if (!label) return { ok: false, reason: "template_not_recorded", status: "inactive", financialWrites: 0, writes: 0 };
  return {
    ok: true,
    name: label,
    action: actionKind,
    when: String(known?.trigger || trigger || "manual").slice(0, 40),
    status: "inactive",
    financialWrites: 0,
    writes: 1,
  };
}

export function periodDraft({ name, startsAt, endsAt } = {}) {
  const label = String(name || "").trim().slice(0, 80);
  const starts = String(startsAt || "").trim();
  const ends = String(endsAt || "").trim();
  if (!label || !/^\d{2}:\d{2}$/.test(starts) || !/^\d{2}:\d{2}$/.test(ends) || starts === ends) {
    return { ok: false, reason: "service_period_invalid", active: false, writes: 0 };
  }
  return { ok: true, name: label, startsAt: starts, endsAt: ends, active: false, writes: 1 };
}

export function sandboxResult({ inserted = false, refused = null } = {}) {
  if (refused) {
    return {
      ok: false,
      reason: refused,
      sandbox: true,
      duplicate: false,
      liveTasksCreated: 0,
      notificationsSent: 0,
      sandboxTasksCreated: 0,
      financialWrites: 0,
    };
  }
  return {
    ok: true,
    sandbox: true,
    duplicate: inserted !== true,
    liveTasksCreated: 0,
    notificationsSent: 0,
    sandboxTasksCreated: inserted === true ? 1 : 0,
    financialWrites: 0,
  };
}

function serviceDayView(rows) {
  const row = rows.find((item) => item?.key === "service_day_boundary");
  const start = typeof row?.value === "object" && row.value ? row.value.start : null;
  if (typeof start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(start)) {
    return { status: "recorded", timeZone: "Asia/Riyadh", start };
  }
  return { status: "not_configured", timeZone: "Asia/Riyadh", start: null };
}

export function settingsView(rows = [], periods = [], templates = []) {
  const settings = {};
  rows.forEach((row) => {
    if (row && ALLOWED_KEYS.has(row.key)) settings[row.key] = row.value;
  });
  return {
    ok: true,
    displayName: "NAC",
    displayNameLock: settingDecision("name"),
    currencyLock: settingDecision("currency"),
    taxLock: settingDecision("tax_rate"),
    settings,
    serviceDay: serviceDayView(rows),
    empty: Object.keys(settings).length === 0,
    periods,
    templates,
    writes: 0,
  };
}

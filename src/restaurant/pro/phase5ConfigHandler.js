/**
 * Phase 5 configuration writes.
 * Brand, currency, and tax are not stored. Tax proposals keep a future date
 * and do not update restaurant_bills. Sandbox rows go to restaurant_sandbox_tasks,
 * never restaurant_tasks, and send no notification.
 */

import { randomBytes } from "crypto";
import { previewAutomation } from "./commercial.js";
import {
  branchSettingChange,
  periodDraft,
  sandboxResult,
  settingsView,
  templateDecision,
} from "./phase5Config.js";

const MANAGER = new Set(["manager", "administrator"]);
const ALLOWED = ["timezone", "language", "logo_color", "preparation_threshold_minutes", "notification_policy"];
const TEMPLATE_NAMES = [
  "VIP arrival",
  "Delayed guest assistance",
  "Reservation conflict",
  "Overdue cleaning",
  "Cashier variance",
  "Product unavailable",
];

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

function id(prefix) {
  return `${prefix}-${randomBytes(6).toString("hex")}`;
}

async function listConfig(client, branchId) {
  const rows = (await client.query(
    `select key, value from restaurant_branch_settings
     where branch_id = $1 and key = any($2::text[])`,
    [branchId, [...ALLOWED, "service_day_boundary"]],
  )).rows;
  const periods = (await client.query(
    `select id, name, starts_at, ends_at, active
     from restaurant_service_periods
     where branch_id = $1
     order by starts_at, name`,
    [branchId],
  )).rows;
  const templates = (await client.query(
    `select id, name, trigger_kind, action_kind, status
     from restaurant_automations
     where branch_id = $1 and name = any($2::text[])
     order by name`,
    [branchId, TEMPLATE_NAMES],
  )).rows;
  return settingsView(rows, periods, templates);
}

export async function handlePhase5Config(client, session, body = {}) {
  const action = body.action;
  const known = new Set([
    "restaurantConfig",
    "saveBranchSetting",
    "createServicePeriod",
    "setServicePeriodActive",
    "createTemplate",
    "setAutomationStatus",
    "runSandbox",
    "proposeTax",
  ]);
  if (!known.has(action)) return null;

  const role = session?.role;
  const branchId = session?.branchId;
  if (!MANAGER.has(role) || !branchId) {
    return { ok: false, reason: "settings_restricted", writes: 0, financialWrites: 0 };
  }

  if (action === "restaurantConfig") return listConfig(client, branchId);

  if (action === "saveBranchSetting") {
    const change = branchSettingChange(clean(body.key, 40), body.value);
    if (!change.ok) return change;
    await client.query(
      `insert into restaurant_branch_settings (branch_id, key, value)
       values ($1, $2, $3::jsonb)
       on conflict (branch_id, key) do update set value = excluded.value, updated_at = now()`,
      [branchId, change.key, JSON.stringify(change.value)],
    );
    return { ...change, branchId };
  }

  if (action === "createServicePeriod") {
    const draft = periodDraft({ name: body.name, startsAt: body.startsAt, endsAt: body.endsAt });
    if (!draft.ok) return draft;
    const periodId = id("period");
    await client.query(
      `insert into restaurant_service_periods (id, branch_id, name, starts_at, ends_at, active)
       values ($1, $2, $3, $4, $5, false)`,
      [periodId, branchId, draft.name, draft.startsAt, draft.endsAt],
    );
    return { ok: true, id: periodId, active: false, financialWrites: 0 };
  }

  if (action === "setServicePeriodActive") {
    if (body.active !== true && body.active !== false) {
      return { ok: false, reason: "service_period_invalid", writes: 0 };
    }
    const updated = await client.query(
      `update restaurant_service_periods
       set active = $3
       where id = $1 and branch_id = $2
       returning id, active`,
      [body.id, branchId, body.active],
    );
    if (!updated.rowCount) return { ok: false, reason: "service_period_not_recorded", writes: 0 };
    return { ok: true, id: updated.rows[0].id, active: updated.rows[0].active, financialWrites: 0 };
  }

  if (action === "createTemplate") {
    const draft = templateDecision({
      templateKey: body.templateKey,
      name: body.name,
      action: body.actionKind,
      trigger: body.trigger,
      status: body.status,
    });
    if (!draft.ok) return draft;
    const templateId = id("auto");
    await client.query(
      `insert into restaurant_automations (id, branch_id, name, trigger_kind, action_kind, status, created_by)
       values ($1, $2, $3, $4, $5, 'inactive', $6)`,
      [templateId, branchId, draft.name, draft.when, draft.action, session.email || "manager"],
    );
    return { ok: true, id: templateId, name: draft.name, status: "inactive", financialWrites: 0 };
  }

  if (action === "setAutomationStatus") {
    if (body.status === "active") return { ok: false, reason: "owner_approval_required", financialWrites: 0, writes: 0 };
    return null;
  }

  if (action === "proposeTax") {
    const effectiveOn = clean(body.effectiveOn, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn || "")) {
      return { ok: false, reason: "tax_change_not_effective_dated", billWrites: 0, writes: 0 };
    }
    const future = (await client.query("select $1::date > current_date as future", [effectiveOn])).rows[0];
    if (!future?.future) return { ok: false, reason: "tax_change_not_effective_dated", billWrites: 0, writes: 0 };
    await client.query(
      `insert into restaurant_tax_proposals (id, branch_id, effective_on)
       values ($1, $2, $3::date)`,
      [id("tax"), branchId, effectiveOn],
    );
    return { ok: true, effectiveOn, billWrites: 0, appliedToBills: false, writes: 1 };
  }

  if (action === "runSandbox") {
    const rule = (await client.query(
      `select id, name, trigger_kind, action_kind, status
       from restaurant_automations where id = $1 and branch_id = $2`,
      [body.automationId, branchId],
    )).rows[0];
    if (!rule) return sandboxResult({ refused: "automation_not_recorded" });
    const preview = previewAutomation({
      id: rule.id,
      status: rule.status,
      action: rule.action_kind,
      when: rule.trigger_kind,
    }, { event: body.event || rule.trigger_kind, entityId: clean(body.duplicateKey, 80) || "sandbox" });
    if (!preview.ok) return sandboxResult({ refused: preview.reason || "financial_action_forbidden" });
    const duplicateKey = clean(body.duplicateKey, 120);
    if (!duplicateKey) return sandboxResult({ refused: "duplicate_key_required" });
    const title = clean(body.title, 80) || rule.name;
    await client.query(
      `insert into restaurant_automation_sandbox (id, branch_id, automation_id, duplicate_key, result)
       values ($1, $2, $3, $4, 'sandbox_task_recorded')
       on conflict (branch_id, automation_id, duplicate_key) do nothing`,
      [id("sand"), branchId, rule.id, duplicateKey],
    );
    const inserted = await client.query(
      `insert into restaurant_sandbox_tasks (id, branch_id, automation_id, title, duplicate_key)
       values ($1, $2, $3, $4, $5)
       on conflict (duplicate_key) do nothing
       returning id`,
      [id("sbox"), branchId, rule.id, title, duplicateKey],
    );
    return sandboxResult({ inserted: inserted.rowCount === 1 });
  }

  return null;
}

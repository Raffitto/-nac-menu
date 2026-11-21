import { randomBytes } from "node:crypto";
import { previewAutomation } from "../../src/restaurant/pro/commercial.js";
import { hourlySales } from "../../src/restaurant/pro/operations.js";
import { attendanceForecast, commercialSplit, draftAutomation } from "../../src/restaurant/pro/phase3.js";

const MANAGER = new Set(["manager", "administrator"]);
const KITCHEN = new Set(["kitchen", "manager", "administrator"]);
const FLOOR = new Set(["runner", "waiter", "kitchen", "manager", "administrator"]);

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

export async function handlePhase3(client, session, body) {
  const role = session.role;
  const branchId = session.branchId;
  if (body.action === "commercial") {
    if (!MANAGER.has(role) && role !== "cashier") return { ok: false, reason: "revenue_restricted" };
    const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || "") ? body.from : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(body.to || "") ? body.to : null;
    const payments = (await client.query(
      `select amount_minor, created_at, test_mode from restaurant_payments
       where branch_id = $1
         and ($2::date is null or created_at >= $2::date)
         and ($3::date is null or created_at < ($3::date + interval '1 day'))`,
      [branchId, from, to],
    )).rows;
    const items = (await client.query(
      `select line_minor, status, category_name, channel_name from restaurant_order_items
       where branch_id = $1
         and ($2::date is null or created_at >= $2::date)
         and ($3::date is null or created_at < ($3::date + interval '1 day'))`,
      [branchId, from, to],
    )).rows;
    const adjustments = (await client.query(
      `select kind, amount_minor from restaurant_adjustments
       where branch_id = $1
         and ($2::date is null or created_at >= $2::date)
         and ($3::date is null or created_at < ($3::date + interval '1 day'))`,
      [branchId, from, to],
    )).rows;
    const products = (await client.query(
      `select item_name, count(*)::int as lines, coalesce(sum(line_minor), 0)::int as amount_minor,
              count(*) filter (where line_minor is null)::int as missing
       from restaurant_order_items
       where branch_id = $1 and status <> 'cancelled'
         and ($2::date is null or created_at >= $2::date)
         and ($3::date is null or created_at < ($3::date + interval '1 day'))
       group by item_name
       order by coalesce(sum(line_minor), 0) desc, item_name
       limit 8`,
      [branchId, from, to],
    )).rows;
    const rounds = (await client.query(
      `select count(*) filter (where orders > 1)::int as extra
       from (
         select session_id, count(*)::int as orders
         from restaurant_orders where branch_id = $1
         group by session_id
       ) sessions`,
      [branchId],
    )).rows[0];
    const conversion = (await client.query(
      `select count(*)::int as reservations,
              count(*) filter (where status in ('seated', 'completed'))::int as seated_or_completed
       from restaurant_reservations where branch_id = $1`,
      [branchId],
    )).rows[0];
    const retention = (await client.query(
      `select count(*)::int as guests,
              count(*) filter (where visits > 1)::int as returned
       from (
         select guest_id, count(*)::int as visits
         from restaurant_reservations
         where branch_id = $1 and guest_id is not null
         group by guest_id
       ) guests`,
      [branchId],
    )).rows[0];
    const split = commercialSplit({
      itemLines: items.map((row) => ({ lineMinor: Number.isInteger(row.line_minor) ? row.line_minor : null, cancelled: row.status === "cancelled" })),
      payments: payments.map((row) => ({ amountMinor: Number.isInteger(row.amount_minor) ? row.amount_minor : null, testMode: row.test_mode !== false })),
      adjustments: adjustments.map((row) => ({ kind: row.kind, amountMinor: Number.isInteger(row.amount_minor) ? row.amount_minor : null })),
    });
    const namedCategories = items.filter((row) => row.category_name && row.status !== "cancelled");
    const namedChannels = items.filter((row) => row.channel_name && row.status !== "cancelled");
    const hours = hourlySales(payments.map((row) => ({
      amountMinor: Number.isInteger(row.amount_minor) ? row.amount_minor : null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      testMode: row.test_mode !== false,
    })));
    return {
      ok: true,
      from,
      to,
      periodLabel: from || to ? "filtered_payment_and_item_timestamps" : "all_recorded_rows",
      ...split,
      categoryStatus: namedCategories.length ? "recorded_on_new_lines" : "category_not_snapshotted_on_existing_lines",
      channelStatus: namedChannels.length ? "recorded_on_new_lines" : "channel_not_snapshotted_on_existing_lines",
      hours: hours.hours,
      hoursDefinition: hours.definition,
      products: products.map((row) => ({
        name: row.item_name,
        lines: row.lines,
        amountMinor: row.missing > 0 ? null : row.amount_minor,
        amountStatus: row.missing > 0 ? "line_amount_missing" : "recorded_item_lines",
      })),
      extraOrderSessions: rounds.extra,
      extraOrderDefinition: "Sessions that have more than one order record. This is not an upsell count.",
      reservationStatusRatio: conversion.reservations ? {
        seatedOrCompleted: conversion.seated_or_completed,
        reservations: conversion.reservations,
        label: "status_ratio_not_campaign_conversion",
      } : null,
      guestReturn: {
        guestsWithReservation: retention.guests,
        guestsWithMoreThanOneReservation: retention.returned,
        source: "restaurant_reservations",
      },
      turnoverStatus: "completed_turn_times_not_recorded",
      spendPerGuestStatus: "covers_not_joined_to_item_sales",
    };
  }
  if (body.action === "forecast") {
    if (!MANAGER.has(role)) return { ok: false, reason: "forecast_restricted" };
    const days = (await client.query(
      `select service_date::text as day, coalesce(sum(party_size), 0)::int as covers
       from restaurant_reservations
       where branch_id = $1 and status not in ('cancelled', 'no_show') and party_size is not null
       group by service_date
       order by service_date`,
      [branchId],
    )).rows;
    return {
      ok: true,
      attendance: attendanceForecast(days.map((row) => row.covers)),
      observedDays: days.length,
      salesForecast: { ok: false, reason: "item_sales_are_not_a_daily_series_in_this_workspace", changesPurchases: false },
      staffing: { ok: false, reason: "labour_hours_not_recorded", changesSchedule: false },
      preparation: { ok: false, reason: "recipe_quantities_not_connected", changesInventory: false },
    };
  }
  if (body.action === "listAutomations") {
    if (!MANAGER.has(role)) return { ok: false, reason: "automation_restricted" };
    const rules = (await client.query(
      `select id, name, trigger_kind, action_kind, status from restaurant_automations
       where branch_id = $1 order by created_at desc limit 20`,
      [branchId],
    )).rows;
    const runs = (await client.query(
      `select automation_id, result, created_at from restaurant_automation_runs
       where branch_id = $1 order by created_at desc limit 8`,
      [branchId],
    )).rows;
    return { ok: true, rules, runs, financialWrites: 0 };
  }
  if (body.action === "saveAutomation") {
    if (!MANAGER.has(role)) return { ok: false, reason: "automation_restricted" };
    const draft = draftAutomation({ name: body.name, action: body.actionKind, when: body.trigger });
    if (!draft.ok) return draft;
    await client.query(
      `insert into restaurant_automations (id, branch_id, name, trigger_kind, action_kind, status, created_by)
       values ($1, $2, $3, $4, $5, 'inactive', $6)`,
      [`auto-${randomBytes(6).toString("hex")}`, branchId, draft.name, draft.when, draft.action, session.email],
    );
    return handlePhase3(client, session, { action: "listAutomations" });
  }
  if (body.action === "setAutomationStatus") {
    if (!MANAGER.has(role)) return { ok: false, reason: "automation_restricted" };
    const status = ["inactive", "active", "paused"].includes(body.status) ? body.status : null;
    if (!status) return { ok: false, reason: "automation_status_invalid", financialWrites: 0 };
    if (status === "active") return { ok: false, reason: "owner_approval_required", financialWrites: 0 };
    const rule = (await client.query(
      `select action_kind from restaurant_automations where id = $1 and branch_id = $2`,
      [body.id, branchId],
    )).rows[0];
    if (!rule) return { ok: false, reason: "automation_not_recorded" };
    if (["refund", "discount", "price_change", "complimentary", "payment"].includes(rule.action_kind)) {
      return { ok: false, reason: "financial_action_forbidden", financialWrites: 0 };
    }
    const updated = await client.query(
      `update restaurant_automations set status = $3 where id = $1 and branch_id = $2 returning id`,
      [body.id, branchId, status],
    );
    if (!updated.rowCount) return { ok: false, reason: "automation_not_recorded", financialWrites: 0 };
    return { ok: true, status, financialWrites: 0 };
  }
  if (body.action === "simulateAutomation") {
    if (!MANAGER.has(role)) return { ok: false, reason: "automation_restricted" };
    const rule = (await client.query(
      `select id, trigger_kind, action_kind, status from restaurant_automations where id = $1 and branch_id = $2`,
      [body.id, branchId],
    )).rows[0];
    if (!rule) return { ok: false, reason: "automation_not_recorded" };
    const preview = previewAutomation({
      id: rule.id,
      when: rule.trigger_kind,
      action: rule.action_kind,
      status: rule.status,
    }, { event: body.event || rule.trigger_kind, entityId: clean(body.entityId, 40) || "preview" });
    const key = preview.duplicateKey || `${rule.id}:preview`;
    const inserted = await client.query(
      `insert into restaurant_automation_runs (id, branch_id, automation_id, duplicate_key, result)
       values ($1, $2, $3, $4, $5)
       on conflict (branch_id, automation_id, duplicate_key) do nothing
       returning id`,
      [`run-${randomBytes(6).toString("hex")}`, branchId, rule.id, key, preview.fired ? "preview_fired" : "preview_not_fired"],
    );
    return { ...preview, duplicate: inserted.rowCount === 0, financialWrites: 0 };
  }
  if (body.action === "kitchenEvent") {
    const kind = body.kind;
    const allowed = kind === "collect" || kind === "deliver" ? FLOOR : KITCHEN;
    if (!allowed.has(role)) return { ok: false, reason: "kitchen_event_not_authorized", financialWrites: 0 };
    if (!["recall", "urgent", "collect", "deliver"].includes(kind) || !clean(body.itemId, 80)) {
      return { ok: false, reason: "kitchen_event_invalid", financialWrites: 0 };
    }
    await client.query(
      `insert into restaurant_kitchen_events (id, branch_id, item_id, kind, actor_email, note)
       values ($1, $2, $3, $4, $5, $6)`,
      [`kitch-${randomBytes(6).toString("hex")}`, branchId, clean(body.itemId, 80), kind, session.email, clean(body.note, 140)],
    );
    return { ok: true, kind, changesItemStatus: false, amountMinor: 0, financialWrites: 0 };
  }
  if (body.action === "branchAssumptions") {
    const settings = (await client.query(
      `select key from restaurant_branch_settings where branch_id = $1`,
      [branchId],
    )).rows;
    const periods = (await client.query(
      `select name, starts_at, ends_at, active from restaurant_service_periods where branch_id = $1 and active = true`,
      [branchId],
    )).rows;
    return {
      ok: true,
      storedSettings: settings.length,
      activeServicePeriods: periods,
      assumptions: [
        { key: "brand", value: "NAC", source: "owner_has_not_approved_a_new_name" },
        { key: "currency_display", value: "SAR", source: "interface_and_order_lines" },
        { key: "tax", value: "inclusive_vat_15_half_up", source: "billing_code" },
        { key: "stations", value: "recorded_active_stations", source: "restaurant_stations" },
      ],
      writes: 0,
    };
  }
  return null;
}

import { randomBytes } from "node:crypto";
import { serviceStep, settingDecision, timeChangeAllowed, verifiedSeatChange } from "../../src/restaurant/pro/phase4.js";

const MANAGER = new Set(["manager", "administrator"]);
const HOST = new Set(["manager", "administrator", "host"]);
const KITCHEN = new Set(["kitchen", "chef", "bar", "barista", "supervisor", "manager", "administrator"]);
const FLOOR = new Set(["runner", "waiter", "kitchen", "manager", "administrator"]);

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

export async function handlePhase4(client, session, body) {
  const role = session.role;
  const branchId = session.branchId;
  if (body.action === "changeReservation") {
    if (!HOST.has(role)) return { ok: false, reason: "reservation_restricted", writes: 0 };
    const current = (await client.query(
      `select id, status, table_id, to_char(service_date, 'YYYY-MM-DD') as service_date, service_time, duration_minutes
       from restaurant_reservations where id = $1 and branch_id = $2`,
      [body.reservationId, branchId],
    )).rows[0];
    if (!current) return { ok: false, reason: "reservation_not_recorded", writes: 0 };
    const others = (await client.query(
      `select id, status, table_id, to_char(service_date, 'YYYY-MM-DD') as service_date, service_time, duration_minutes
       from restaurant_reservations
       where branch_id = $1 and table_id = $2 and id <> $3`,
      [branchId, current.table_id, current.id],
    )).rows;
    const decision = timeChangeAllowed({
      reservation: {
        id: current.id,
        status: current.status,
        date: current.service_date,
        time: current.service_time,
        tableId: current.table_id,
        durationMinutes: current.duration_minutes,
      },
      nextTime: clean(body.time, 5),
      nextDuration: Number.isInteger(body.durationMinutes) ? body.durationMinutes : undefined,
      others: others.map((row) => ({
        id: row.id,
        status: row.status,
        date: row.service_date,
        time: row.service_time,
        tableId: row.table_id,
        durationMinutes: row.duration_minutes,
      })),
    });
    if (!decision.ok) return decision;
    const updated = await client.query(
      `update restaurant_reservations set service_time = $3, duration_minutes = $4 where id = $1 and branch_id = $2 returning id`,
      [current.id, branchId, decision.time, decision.durationMinutes],
    );
    if (!updated.rowCount) return { ok: false, reason: "reservation_not_recorded", writes: 0, financialWrites: 0 };
    await client.query(
      "select public.restaurant_audit($1, 'reservation_changed', $2, $3::jsonb)",
      [branchId, current.id, JSON.stringify({
        previous_state: current.service_time,
        resulting_state: decision.time,
        status: "service_time",
      })],
    );
    await client.query(
      `insert into restaurant_reservation_changes
        (id, branch_id, reservation_id, field_name, previous_value, next_value, actor_email)
       values ($1, $2, $3, 'service_time', $4, $5, $6)`,
      [`chg-${randomBytes(6).toString("hex")}`, branchId, current.id, current.service_time, decision.time, session.email],
    );
    return { ok: true, time: decision.time, durationMinutes: decision.durationMinutes, financialWrites: 0 };
  }
  if (body.action === "setVerifiedSeats") {
    if (!MANAGER.has(role)) return { ok: false, reason: "capacity_restricted" };
    const decision = verifiedSeatChange({ seats: body.seats });
    if (!decision.ok) return decision;
    const updated = await client.query(
      `update restaurant_tables set verified_seats = $3 where id = $1 and branch_id = $2 and active = true returning id`,
      [body.tableId, branchId, decision.seats],
    );
    if (!updated.rowCount) return { ok: false, reason: "table_not_recorded", copiesOperationalEstimate: false };
    return { ok: true, seats: decision.seats, copiesOperationalEstimate: false, financialWrites: 0 };
  }
  if (body.action === "advanceService") {
    const allowed = body.step === "recall" ? KITCHEN : FLOOR;
    if (!allowed.has(role)) return { ok: false, reason: "service_step_not_authorized", financialWrites: 0 };
    const item = (await client.query(
      `select i.status, i.collected_at, i.delivered_at, b.finalized_at
       from restaurant_order_items i
       left join restaurant_bills b on b.id = i.bill_id
       where i.id = $1 and i.branch_id = $2`,
      [body.itemId, branchId],
    )).rows[0];
    if (!item) return { ok: false, reason: "item_not_found", financialWrites: 0 };
    const decision = serviceStep({
      status: item.status,
      collectedAt: item.collected_at,
      deliveredAt: item.delivered_at,
      finalized: Boolean(item.finalized_at),
      step: body.step,
    });
    if (!decision.ok) return decision;
    if (body.step === "collect") {
      const marked = await client.query(
        `update restaurant_order_items
         set collected_at = now(), collected_by = $3
         where id = $1 and branch_id = $2 and status = 'ready' and collected_at is null
         returning id`,
        [body.itemId, branchId, session.email],
      );
      if (!marked.rowCount) return { ok: false, reason: "already_collected", financialWrites: 0 };
    } else if (body.step === "deliver") {
      await client.query("select restaurant_set_item_status($1, 'served')", [body.itemId]);
      await client.query(
        `update restaurant_order_items set delivered_at = now(), delivered_by = $3
         where id = $1 and branch_id = $2 and delivered_at is null`,
        [body.itemId, branchId, session.email],
      );
    } else {
      await client.query("savepoint phase4_recall");
      try {
        await client.query("select set_config('request.jwt.claim.email', $1, true)", [session.email]);
        await client.query("select public.restaurant_recall_order_item($1)", [body.itemId]);
        await client.query("release savepoint phase4_recall");
      } catch (error) {
        await client.query("rollback to savepoint phase4_recall");
        const reason = String(error?.message || "recall_not_allowed")
          .split("\n")[0]
          .replace(/^error:\s*/i, "")
          .trim()
          .slice(0, 80) || "recall_not_allowed";
        return { ok: false, reason, financialWrites: 0 };
      }
    }
    return { ...decision, actor: session.email };
  }
  if (body.action === "saveSetting") {
    if (!MANAGER.has(role)) return { ok: false, reason: "settings_restricted", writes: 0 };
    const decision = settingDecision(clean(body.key, 40));
    if (!decision.ok) return decision;
    return { ...decision, saved: false, reason: "not_saved_during_nac_development" };
  }
  if (body.action === "sandboxAutomation") {
    if (!MANAGER.has(role)) return { ok: false, reason: "automation_restricted", financialWrites: 0 };
    const rule = (await client.query(
      `select id, action_kind, status from restaurant_automations where id = $1 and branch_id = $2`,
      [body.id, branchId],
    )).rows[0];
    if (!rule) return { ok: false, reason: "automation_not_recorded", financialWrites: 0 };
    if (["refund", "discount", "price_change", "complimentary", "payment"].includes(rule.action_kind)) {
      return { ok: false, reason: "financial_action_forbidden", financialWrites: 0 };
    }
    const key = `sandbox:${clean(body.entityId, 40) || "synthetic"}`;
    const inserted = await client.query(
      `insert into restaurant_automation_sandbox (id, branch_id, automation_id, duplicate_key, result)
       values ($1, $2, $3, $4, 'sandbox_task_recorded')
       on conflict (branch_id, automation_id, duplicate_key) do nothing
       returning id`,
      [`sand-${randomBytes(6).toString("hex")}`, branchId, rule.id, key],
    );
    return {
      ok: true,
      sandbox: true,
      liveTasksCreated: 0,
      notificationsSent: 0,
      duplicate: inserted.rowCount === 0,
      financialWrites: 0,
      ruleStatus: rule.status,
    };
  }
  return null;
}

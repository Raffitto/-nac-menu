import { randomBytes } from "node:crypto";
import { createTask, publishEvent } from "./connectedStore.mjs";
import { evaluateService } from "./serviceIntelligence.mjs";
import { monitorInterval, pushEndpointAllowed, tableLifecycle } from "../../src/restaurant/connected/serviceMetrics.js";

function id(prefix) {
  return `${prefix}-${randomBytes(8).toString("hex")}`;
}

async function dutiesOf(client, email, branchId) {
  const rows = (await client.query(
    "select duty from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2",
    [email, branchId],
  )).rows;
  return rows.map((row) => row.duty);
}

function isManager(duties) {
  return duties.includes("manager");
}

export async function runBranch(client, { email, branchId, force = false }) {
  await client.query(
    "insert into restaurant_service_monitor (branch_id) values ($1) on conflict (branch_id) do nothing",
    [branchId],
  );
  const row = (await client.query(
    "select * from restaurant_service_monitor where branch_id = $1",
    [branchId],
  )).rows[0];
  if (!row.enabled || row.paused_at) return { ok: true, branchId, skipped: "paused" };
  const elapsed = row.last_run_at ? (Date.now() - new Date(row.last_run_at).getTime()) / 1000 : Infinity;
  if (!force && elapsed < Number(row.interval_seconds)) return { ok: true, branchId, skipped: "interval" };
  const baseline = !row.baseline_at;
  const result = await evaluateService(client, { email, branchId }, {
    notify: !baseline,
    baselineAt: row.baseline_at,
  });
  await client.query(
    `update restaurant_service_monitor
     set baseline_at = coalesce(baseline_at, now()),
         last_run_at = now(),
         last_error = $2,
         updated_at = now()
     where branch_id = $1`,
    [branchId, result.ok ? null : result.reason],
  );
  if (result.ok) await assignDueChecklists(client, { email, branchId, role: "manager" });
  return {
    ok: result.ok,
    branchId,
    baseline,
    reason: result.reason || null,
    opened: result.counts?.opened ?? 0,
    resolved: result.counts?.resolved ?? 0,
  };
}

export async function tickMonitors(adminPool, withStaff) {
  const admin = await adminPool.connect();
  let locked = false;
  try {
    const lock = await admin.query("select pg_try_advisory_lock(44044) as ok");
    locked = lock.rows[0].ok === true;
    if (!locked) return { ok: true, skipped: "already_running" };
    const branches = (await admin.query(
      `select distinct on (branch_id) branch_id, email
       from restaurant_staff_duties
       where duty = 'manager'
       order by branch_id, email`,
    )).rows;
    const results = [];
    for (const branch of branches) {
      try {
        const result = await withStaff(branch.email, branch.branch_id, (client) => runBranch(client, {
          email: branch.email,
          branchId: branch.branch_id,
        }), { notify: false });
        results.push(result);
      } catch (error) {
        results.push({ ok: false, branchId: branch.branch_id, reason: String(error.message || "monitor_failed").split("\n")[0] });
      }
    }
    return { ok: true, results };
  } finally {
    if (locked) await admin.query("select pg_advisory_unlock(44044)");
    admin.release();
  }
}

export async function monitorControl(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties)) return { ok: false, reason: "role_forbidden" };
  await client.query(
    "insert into restaurant_service_monitor (branch_id) values ($1) on conflict (branch_id) do nothing",
    [session.branchId],
  );
  if (body.action === "pauseMonitor") {
    await client.query(
      "update restaurant_service_monitor set paused_at = now(), paused_by = $2, enabled = false, updated_at = now() where branch_id = $1",
      [session.branchId, session.email],
    );
  }
  if (body.action === "resumeMonitor") {
    await client.query(
      "update restaurant_service_monitor set paused_at = null, paused_by = null, enabled = true, updated_at = now() where branch_id = $1",
      [session.branchId],
    );
  }
  if (body.action === "setMonitorInterval") {
    const seconds = monitorInterval(body.intervalSeconds);
    if (!seconds) return { ok: false, reason: "interval_invalid" };
    await client.query(
      "update restaurant_service_monitor set interval_seconds = $2, updated_at = now() where branch_id = $1",
      [session.branchId, seconds],
    );
  }
  const row = (await client.query(
    "select enabled, interval_seconds, baseline_at, last_run_at, last_error, paused_at from restaurant_service_monitor where branch_id = $1",
    [session.branchId],
  )).rows[0];
  return { ok: true, monitor: row };
}

export async function setAutoClean(client, session, enabled) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties)) return { ok: false, reason: "role_forbidden" };
  await client.query(
    `insert into restaurant_turnover_settings (branch_id, auto_clean, updated_by)
     values ($1, $2, $3)
     on conflict (branch_id) do update set auto_clean = excluded.auto_clean, updated_by = excluded.updated_by, updated_at = now()`,
    [session.branchId, enabled === true, session.email],
  );
  return { ok: true, autoClean: enabled === true };
}

export async function turnoverTables(client, sessionId) {
  const rows = (await client.query(
    "select table_id from restaurant_session_tables where session_id = $1",
    [sessionId],
  )).rows;
  return [...new Set(rows.map((row) => row.table_id).filter(Boolean))];
}

export async function recordTurnover(client, session, { sessionId, tableIds, clean, reason }) {
  const ids = tableIds.length ? tableIds : [];
  for (const tableId of ids) {
    const existingTask = clean ? (await client.query(
      `select id from restaurant_tasks
       where branch_id = $1 and kind = 'clean_table' and table_id = $2
         and status not in ('completed', 'cancelled')
       order by requested_at desc limit 1`,
      [session.branchId, tableId],
    )).rows[0] : null;
    let taskId = existingTask?.id || null;
    if (clean && !taskId) {
      const created = await createTask(client, session, {
        kind: "clean_table",
        tableId,
        location: `Table ${tableId}`,
        priority: "high",
        notes: "Guest left. Clean the table.",
      });
      taskId = created.taskId || null;
      await publishEvent(client, {
        branchId: session.branchId,
        kind: "table_cleaning_requested",
        tableId,
        sessionId,
        dedupeKey: `table_cleaning_requested:${sessionId}:${tableId}`,
        payload: { tableId },
      });
      await client.query("select restaurant_set_table_hold($1, $2)", [tableId, "cleaning"]);
    }
    await client.query(
      `insert into restaurant_turnover
        (id, branch_id, session_id, table_id, phase, departed_at, cleaning_requested_at, ready_at, task_id)
       values ($1, $2, $3, $4, $5, now(), case when $6 then now() else null end, case when $6 then null else now() end, $7)
       on conflict (branch_id, session_id, table_id) do update set
         phase = excluded.phase,
         cleaning_requested_at = coalesce(restaurant_turnover.cleaning_requested_at, excluded.cleaning_requested_at),
         ready_at = coalesce(restaurant_turnover.ready_at, excluded.ready_at),
         task_id = coalesce(restaurant_turnover.task_id, excluded.task_id)`,
      [id("turn"), session.branchId, sessionId, tableId, clean ? "cleaning" : "ready", clean, taskId],
    );
  }
  if (reason) {
    await client.query(
      "select restaurant_record_incident($1, 'turnover_override', 'session', $2, $3, $4)",
      [session.branchId, sessionId, reason.slice(0, 400), "A manager changed the table turnover. The bill was not changed."],
    );
  }
  return { ok: true, tables: ids.length };
}

export async function markTurnoverReady(client, branchId, tableId, taskId) {
  await client.query(
    `update restaurant_turnover
     set phase = 'ready', ready_at = coalesce(ready_at, now())
     where branch_id = $1 and table_id = $2 and ready_at is null`,
    [branchId, tableId],
  );
  if (taskId) {
    await client.query(
      "update restaurant_turnover set task_id = coalesce(task_id, $2) where branch_id = $1 and table_id = $3",
      [branchId, taskId, tableId],
    );
  }
}

export async function saveChecklistTemplate(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties)) return { ok: false, reason: "role_forbidden" };
  const name = String(body.name || "").trim().slice(0, 80);
  const label = String(body.itemLabel || "").trim().slice(0, 160);
  const duty = String(body.duty || "").trim().slice(0, 40);
  const kind = String(body.kind || "readiness").trim().slice(0, 40);
  const time = String(body.scheduleTime || "").trim();
  if (!name || !label || !duty) return { ok: false, reason: "checklist_invalid" };
  if (time && !/^\d{2}:\d{2}$/.test(time)) return { ok: false, reason: "schedule_invalid" };
  const templateId = body.templateId || id("check");
  await client.query(
    `insert into restaurant_checklist_templates
      (id, branch_id, name, kind, duty, active, schedule_times, created_by)
     values ($1, $2, $3, $4, $5, false, $6, $7)
     on conflict (id) do update set name = excluded.name, duty = excluded.duty, schedule_times = excluded.schedule_times`,
    [templateId, session.branchId, name, kind, duty, time ? [time] : [], session.email],
  );
  await client.query(
    `insert into restaurant_checklist_template_items (id, template_id, branch_id, label, sort)
     values ($1, $2, $3, $4, 0)`,
    [id("check-item"), templateId, session.branchId, label],
  );
  return { ok: true, templateId, active: false };
}

export async function setChecklistActive(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties)) return { ok: false, reason: "role_forbidden" };
  const updated = await client.query(
    "update restaurant_checklist_templates set active = $3 where id = $1 and branch_id = $2 returning id",
    [body.templateId, session.branchId, body.active === true],
  );
  if (!updated.rows[0]) return { ok: false, reason: "checklist_not_found" };
  return { ok: true, active: body.active === true };
}

export async function assignDueChecklists(client, session, now = new Date()) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties) && session.role !== "manager") return { ok: false, reason: "role_forbidden" };
  const templates = (await client.query(
    "select * from restaurant_checklist_templates where branch_id = $1 and active = true",
    [session.branchId],
  )).rows;
  const riyadh = new Date(now.getTime() + (3 * 60 * 60 * 1000));
  const minutes = (riyadh.getUTCHours() * 60) + riyadh.getUTCMinutes();
  const day = riyadh.toISOString().slice(0, 10);
  let assigned = 0;
  for (const template of templates) {
    for (const time of template.schedule_times || []) {
      const [hour, minute] = String(time).split(":").map(Number);
      if (!Number.isInteger(hour) || !Number.isInteger(minute)) continue;
      const slotMinutes = (hour * 60) + minute;
      if (minutes < slotMinutes || minutes > slotMinutes + 15) continue;
      const slot = `${day}T${time}`;
      const existing = (await client.query(
        "select id from restaurant_checklist_runs where branch_id = $1 and template_id = $2 and slot = $3",
        [session.branchId, template.id, slot],
      )).rows[0];
      if (existing) continue;
      const runId = id("run");
      const due = new Date(`${day}T${time}:00+03:00`);
      await client.query(
        `insert into restaurant_checklist_runs (id, branch_id, template_id, slot, due_at)
         values ($1, $2, $3, $4, $5)`,
        [runId, session.branchId, template.id, slot, due.toISOString()],
      );
      const items = (await client.query(
        "select id from restaurant_checklist_template_items where template_id = $1 and branch_id = $2",
        [template.id, session.branchId],
      )).rows;
      for (const item of items) {
        await client.query(
          `insert into restaurant_checklist_responses (id, run_id, branch_id, item_id)
           values ($1, $2, $3, $4)`,
          [id("response"), runId, session.branchId, item.id],
        );
      }
      assigned += 1;
    }
  }
  return { ok: true, assigned };
}

export async function completeChecklistItem(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  const state = body.state === "not_applicable" ? "not_applicable" : "completed";
  const evidence = body.evidenceRef ? String(body.evidenceRef).slice(0, 80) : null;
  const updated = await client.query(
    `update restaurant_checklist_responses
     set state = $3, note = $4, evidence_ref = $5, completed_at = now(), completed_by = $6
     where id = $1 and branch_id = $2 and state = 'pending'
     returning run_id`,
    [body.responseId, session.branchId, state, body.note ? String(body.note).slice(0, 400) : null, evidence, session.email],
  );
  if (!updated.rows[0]) return { ok: false, reason: "checklist_item_not_open" };
  const open = (await client.query(
    "select count(*)::int as count from restaurant_checklist_responses where run_id = $1 and state = 'pending'",
    [updated.rows[0].run_id],
  )).rows[0].count;
  if (open === 0) {
    await client.query(
      "update restaurant_checklist_runs set status = 'completed' where id = $1 and status = 'open'",
      [updated.rows[0].run_id],
    );
  }
  return { ok: true, evidenceStored: Boolean(evidence), photoBytesStored: false };
}

export async function verifyChecklist(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!isManager(duties)) return { ok: false, reason: "role_forbidden" };
  const updated = await client.query(
    `update restaurant_checklist_runs
     set verified_by = $3, verified_at = now()
     where id = $1 and branch_id = $2 and status = 'completed'
     returning id`,
    [body.runId, session.branchId, session.email],
  );
  if (!updated.rows[0]) return { ok: false, reason: "checklist_not_ready" };
  return { ok: true };
}

export async function listChecklists(client, session) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  const templates = (await client.query(
    "select id, name, kind, duty, active, schedule_times from restaurant_checklist_templates where branch_id = $1 order by created_at desc limit 20",
    [session.branchId],
  )).rows;
  const runs = (await client.query(
    `select r.id, r.status, r.due_at, r.slot, r.verified_by, t.name,
            case when r.status = 'open' and r.due_at < now() then 'overdue' else r.status end as display_status
     from restaurant_checklist_runs r
     join restaurant_checklist_templates t on t.id = r.template_id
     where r.branch_id = $1
     order by r.due_at desc limit 20`,
    [session.branchId],
  )).rows;
  return { ok: true, templates, runs, mandatory: false };
}

export async function markMissedChecklists(client, branchId) {
  await client.query(
    `update restaurant_checklist_runs r
     set status = 'missed'
     from restaurant_checklist_templates t
     where t.id = r.template_id and r.branch_id = $1 and r.status = 'open'
       and r.due_at < now() - make_interval(secs => t.escalate_seconds)`,
    [branchId],
  );
}

export async function handoverSnapshot(client, branchId) {
  const occupied = (await client.query(
    "select id, table_id from restaurant_sessions where branch_id = $1 and status = 'open'",
    [branchId],
  )).rows;
  const bills = (await client.query(
    "select count(*)::int as count from restaurant_bills where branch_id = $1 and status = 'open' and finalized_at is null",
    [branchId],
  )).rows[0].count;
  const reservations = (await client.query(
    `select count(*)::int as count from restaurant_reservations
     where branch_id = $1 and status = 'booked' and service_date = (now() at time zone 'Asia/Riyadh')::date`,
    [branchId],
  )).rows[0].count;
  const assistance = (await client.query(
    `select count(*)::int as count
     from restaurant_events e
     where e.branch_id = $1 and e.kind = 'guest_assistance'
       and not exists (
         select 1 from restaurant_notifications n where n.event_id = e.id and n.acked_at is not null
       )`,
    [branchId],
  )).rows[0].count;
  const delayed = (await client.query(
    "select count(*)::int as count from restaurant_service_alerts where branch_id = $1 and resolved_at is null",
    [branchId],
  )).rows[0].count;
  const tasks = (await client.query(
    "select count(*)::int as count from restaurant_tasks where branch_id = $1 and status not in ('completed', 'cancelled')",
    [branchId],
  )).rows[0].count;
  const equipment = (await client.query(
    `select count(*)::int as count from restaurant_tasks
     where branch_id = $1 and kind = 'equipment' and status not in ('completed', 'cancelled')`,
    [branchId],
  )).rows[0].count;
  const checklists = (await client.query(
    "select count(*)::int as count from restaurant_checklist_runs where branch_id = $1 and status = 'open'",
    [branchId],
  )).rows[0].count;
  const unavailable = (await client.query(
    `select count(*)::int as count from restaurant_events
     where branch_id = $1 and kind = 'product_unavailable' and created_at > now() - interval '12 hours'`,
    [branchId],
  )).rows[0].count;
  const shift = (await client.query(
    "select id, status from restaurant_shifts where branch_id = $1 order by opened_at desc limit 1",
    [branchId],
  )).rows[0];
  const phases = occupied.map((row) => tableLifecycle({ sessionStatus: "open", itemCount: 1 }));
  return {
    occupiedTables: occupied.length,
    dining: phases.filter((phase) => phase === "Dining").length,
    openBills: bills,
    reservationsToday: reservations,
    unacknowledgedAssistance: assistance,
    openServiceAlerts: delayed,
    openTasks: tasks,
    equipmentTasks: equipment,
    openChecklists: checklists,
    recentUnavailableProducts: unavailable,
    cashierShift: shift ? shift.status : "not_recorded",
    source: "local_restaurant_records",
  };
}

export async function createHandover(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  const snapshot = await handoverSnapshot(client, session.branchId);
  const handoverId = id("handover");
  await client.query(
    `insert into restaurant_handovers (id, branch_id, outgoing_email, note, snapshot)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [handoverId, session.branchId, session.email, body.note ? String(body.note).slice(0, 800) : null, JSON.stringify(snapshot)],
  );
  return { ok: true, handoverId, snapshot };
}

export async function acknowledgeHandover(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  const updated = await client.query(
    `update restaurant_handovers
     set acknowledged_at = now(), acknowledged_by = $3
     where id = $1 and branch_id = $2 and acknowledged_at is null
     returning id`,
    [body.handoverId, session.branchId, session.email],
  );
  if (!updated.rows[0]) return { ok: false, reason: "handover_not_open" };
  return { ok: true };
}

export async function listHandovers(client, session) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  const rows = (await client.query(
    `select id, outgoing_email, note, snapshot, created_at, acknowledged_at, acknowledged_by
     from restaurant_handovers where branch_id = $1 order by created_at desc limit 10`,
    [session.branchId],
  )).rows;
  return { ok: true, handovers: rows };
}

export async function registerPush(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.length) return { ok: false, reason: "role_forbidden" };
  if (!pushEndpointAllowed(body.endpoint)) return { ok: false, reason: "push_endpoint_rejected" };
  const p256dh = String(body.p256dh || "");
  const auth = String(body.auth || "");
  if (!p256dh || p256dh.length > 200 || !auth || auth.length > 200) return { ok: false, reason: "push_keys_invalid" };
  const existing = (await client.query(
    "select id, revoked_at from restaurant_push_subscriptions where branch_id = $1 and endpoint = $2",
    [session.branchId, body.endpoint],
  )).rows[0];
  if (existing && !existing.revoked_at) return { ok: true, subscriptionId: existing.id, duplicate: true, delivered: false };
  const subscriptionId = existing?.id || id("push");
  await client.query(
    `insert into restaurant_push_subscriptions
      (id, branch_id, email, endpoint, p256dh, auth_secret, preferences)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)
     on conflict (branch_id, endpoint) do update set
       email = excluded.email, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
       preferences = excluded.preferences, revoked_at = null, expired_at = null`,
    [
      subscriptionId,
      session.branchId,
      session.email,
      body.endpoint,
      p256dh,
      auth,
      JSON.stringify(body.preferences && typeof body.preferences === "object" ? body.preferences : {}),
    ],
  );
  return { ok: true, subscriptionId, duplicate: false, delivered: false, physicalDeviceVerified: false };
}

export async function revokePush(client, session, body) {
  const updated = await client.query(
    `update restaurant_push_subscriptions
     set revoked_at = now()
     where branch_id = $1 and lower(email) = lower($2) and (id = $3 or endpoint = $4) and revoked_at is null
     returning id`,
    [session.branchId, session.email, body.subscriptionId || "", body.endpoint || ""],
  );
  if (!updated.rows[0]) return { ok: false, reason: "subscription_not_found" };
  return { ok: true };
}

export async function queuePushAttempt(client, session, body) {
  const subscription = (await client.query(
    `select id, revoked_at, expired_at from restaurant_push_subscriptions
     where id = $1 and branch_id = $2 and lower(email) = lower($3)`,
    [body.subscriptionId, session.branchId, session.email],
  )).rows[0];
  if (!subscription) return { ok: false, reason: "subscription_not_found" };
  if (subscription.revoked_at || subscription.expired_at) return { ok: false, reason: "subscription_inactive" };
  const dedupe = String(body.dedupeKey || "").slice(0, 120);
  if (!dedupe) return { ok: false, reason: "dedupe_required" };
  const inserted = await client.query(
    `insert into restaurant_push_attempts (id, branch_id, subscription_id, dedupe_key, status, reason)
     values ($1, $2, $3, $4, 'not_sent', 'vapid_not_configured')
     on conflict (subscription_id, dedupe_key) do nothing
     returning id`,
    [id("push-attempt"), session.branchId, subscription.id, dedupe],
  );
  return {
    ok: true,
    duplicate: !inserted.rows[0],
    status: "not_sent",
    reason: "vapid_not_configured",
    physicalDeviceVerified: false,
  };
}

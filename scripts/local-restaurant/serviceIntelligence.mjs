import { randomBytes } from "node:crypto";
import { publishEvent } from "./connectedStore.mjs";
import {
  POLICY_DEFAULTS,
  POLICY_KEYS,
  averageSeconds,
  courseGaps,
  pairSeconds,
  shouldNotifyAfterBaseline,
  stationClass,
} from "../../src/restaurant/connected/serviceMetrics.js";

function id(prefix) {
  return `${prefix}-${randomBytes(8).toString("hex")}`;
}

function manages(duties) {
  return duties.includes("manager") || duties.includes("supervisor");
}

async function dutiesOf(client, email, branchId) {
  const rows = (await client.query(
    "select duty from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2",
    [email, branchId],
  )).rows;
  return rows.map((row) => row.duty);
}

export async function ensurePolicy(client, branchId) {
  for (const key of POLICY_KEYS) {
    await client.query(
      `insert into restaurant_service_policy (branch_id, key, seconds)
       values ($1, $2, $3)
       on conflict (branch_id, key) do nothing`,
      [branchId, key, POLICY_DEFAULTS[key]],
    );
  }
}

async function policyMap(client, branchId) {
  await ensurePolicy(client, branchId);
  const rows = (await client.query(
    "select key, seconds from restaurant_service_policy where branch_id = $1",
    [branchId],
  )).rows;
  return Object.fromEntries(rows.map((row) => [row.key, Number(row.seconds)]));
}

function ageSeconds(stamp, now) {
  const from = stamp ? new Date(stamp).getTime() : NaN;
  if (!Number.isFinite(from)) return null;
  return Math.round((now - from) / 1000);
}

async function openAlert(client, branchId, alert, options = {}) {
  const existing = (await client.query(
    `select id from restaurant_service_alerts
     where branch_id = $1 and dedupe_key = $2 and resolved_at is null`,
    [branchId, alert.dedupe],
  )).rows[0];
  if (existing) return { id: existing.id, created: false };
  const alertId = id("alert");
  await client.query(
    `insert into restaurant_service_alerts
      (id, branch_id, kind, level, entity_type, entity_id, session_id, table_id, dedupe_key, detail)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [alertId, branchId, alert.kind, alert.level, alert.entityType, alert.entityId, alert.sessionId || null, alert.tableId || null, alert.dedupe, alert.detail],
  );
  if (alert.duty && shouldNotifyAfterBaseline(options.baselineAt, alert.observedAt, options.notify !== false)) {
    await publishEvent(client, {
      branchId,
      kind: "service_escalation",
      duty: alert.duty,
      tableId: alert.tableId || null,
      sessionId: alert.sessionId || null,
      dedupeKey: `escalation:${alert.dedupe}:${alert.level}`,
      payload: { alertId, kind: alert.kind, level: alert.level },
    });
  }
  return { id: alertId, created: true };
}

async function resolveMissing(client, branchId, kind, activeKeys) {
  const open = (await client.query(
    `select id, dedupe_key from restaurant_service_alerts
     where branch_id = $1 and kind = $2 and resolved_at is null`,
    [branchId, kind],
  )).rows;
  let resolved = 0;
  for (const row of open) {
    if (activeKeys.has(row.dedupe_key)) continue;
    await client.query(
      "update restaurant_service_alerts set resolved_at = now() where id = $1 and resolved_at is null",
      [row.id],
    );
    resolved += 1;
  }
  return resolved;
}

export async function evaluateService(client, session, options = {}) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!manages(duties)) return { ok: false, reason: "role_forbidden" };
  const branchId = session.branchId;
  const policy = await policyMap(client, branchId);
  const now = Date.now();
  const counts = { opened: 0, resolved: 0, missingTime: 0, courseDelivery: "not_recorded" };
  const alertOptions = { notify: options.notify, baselineAt: options.baselineAt };

  const sessions = (await client.query(
    `select s.id, s.table_id, s.created_at,
            count(i.id) filter (where i.status <> 'cancelled')::int as items
     from restaurant_sessions s
     left join restaurant_orders o on o.session_id = s.id
     left join restaurant_order_items i on i.order_id = o.id
     where s.branch_id = $1 and s.status = 'open'
     group by s.id`,
    [branchId],
  )).rows;
  const seated = new Set();
  for (const row of sessions) {
    const age = ageSeconds(row.created_at, now);
    if (age == null) {
      counts.missingTime += 1;
      continue;
    }
    if (row.items === 0 && age >= policy.seat_without_order) {
      const dedupe = `seat_without_order:${row.id}`;
      seated.add(dedupe);
      const opened = await openAlert(client, branchId, {
        kind: "seat_without_order",
        level: "watch",
        duty: null,
        entityType: "session",
        entityId: row.id,
        sessionId: row.id,
        tableId: row.table_id,
        dedupe,
        detail: "Guests are seated and no order item is recorded.",
      }, alertOptions);
      if (opened.created) counts.opened += 1;
    }
  }
  counts.resolved += await resolveMissing(client, branchId, "seat_without_order", seated);

  const items = (await client.query(
    `select i.id, i.status, i.status_at, i.priced_at, i.station_code, i.station_name, o.session_id, s.table_id
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     join restaurant_sessions s on s.id = o.session_id and s.status = 'open'
     where i.branch_id = $1 and i.status <> 'cancelled'`,
    [branchId],
  )).rows;
  const buckets = {
    kitchen_accept: new Set(),
    food_prep: new Set(),
    drink_prep: new Set(),
    ready_collect: new Set(),
  };
  for (const item of items) {
    const stamp = item.status === "queued" ? (item.status_at || item.priced_at) : item.status_at;
    const age = ageSeconds(stamp, now);
    if (age == null) {
      counts.missingTime += 1;
      continue;
    }
    const station = stationClass(item.station_code, item.station_name);
    if (item.status === "queued" && age >= policy.kitchen_accept) {
      const dedupe = `kitchen_accept:${item.id}`;
      buckets.kitchen_accept.add(dedupe);
      const opened = await openAlert(client, branchId, {
        kind: "kitchen_accept", level: "watch", duty: null, entityType: "item", entityId: item.id,
        sessionId: item.session_id, tableId: item.table_id, dedupe, detail: "The item is still queued.",
      }, alertOptions);
      if (opened.created) counts.opened += 1;
    }
    if ((item.status === "preparing" || item.status === "confirmed") && station === "food" && age >= policy.food_prep) {
      const dedupe = `food_prep:${item.id}`;
      buckets.food_prep.add(dedupe);
      const opened = await openAlert(client, branchId, {
        kind: "food_prep", level: "watch", duty: null, entityType: "item", entityId: item.id,
        sessionId: item.session_id, tableId: item.table_id, dedupe, detail: "Food preparation is past the configured threshold.",
      }, alertOptions);
      if (opened.created) counts.opened += 1;
    }
    if ((item.status === "preparing" || item.status === "confirmed") && station === "drink" && age >= policy.drink_prep) {
      const dedupe = `drink_prep:${item.id}`;
      buckets.drink_prep.add(dedupe);
      const opened = await openAlert(client, branchId, {
        kind: "drink_prep", level: "watch", duty: null, entityType: "item", entityId: item.id,
        sessionId: item.session_id, tableId: item.table_id, dedupe, detail: "Drink preparation is past the configured threshold.",
      }, alertOptions);
      if (opened.created) counts.opened += 1;
    }
    if (item.status === "ready") {
      const levels = [
        age >= policy.ready_collect ? "watch" : null,
        age >= policy.escalate_supervisor ? "supervisor" : null,
        age >= policy.escalate_manager ? "manager" : null,
      ].filter(Boolean);
      for (const level of levels) {
        const dedupe = `ready_collect:${item.id}:${level}`;
        buckets.ready_collect.add(dedupe);
        const duty = level === "watch" ? null : level;
        const opened = await openAlert(client, branchId, {
          kind: "ready_collect",
          level,
          duty,
          entityType: "item",
          entityId: item.id,
          sessionId: item.session_id,
          tableId: item.table_id,
          dedupe,
          observedAt: item.status_at,
          detail: level === "watch" ? "A ready dish has not been collected." : `Ready dish escalated to the ${level}.`,
        }, alertOptions);
        if (opened.created) counts.opened += 1;
      }
    }
  }
  for (const [kind, keys] of Object.entries(buckets)) {
    counts.resolved += await resolveMissing(client, branchId, kind, keys);
  }

  const notices = (await client.query(
    `select e.id, e.kind, e.created_at, e.session_id, e.table_id,
            bool_or(n.acked_at is not null) as acked
     from restaurant_events e
     left join restaurant_notifications n on n.event_id = e.id
     where e.branch_id = $1 and e.kind in ('guest_assistance', 'bill_requested')
     group by e.id`,
    [branchId],
  )).rows;
  const assist = new Set();
  const bills = new Set();
  for (const row of notices) {
    if (row.acked) continue;
    const age = ageSeconds(row.created_at, now);
    if (age == null) continue;
    const limit = row.kind === "guest_assistance" ? policy.assist_ack : policy.bill_request;
    if (age < limit) continue;
    const kind = row.kind === "guest_assistance" ? "assist_ack" : "bill_request";
    const dedupe = `${kind}:${row.id}`;
    (kind === "assist_ack" ? assist : bills).add(dedupe);
    const opened = await openAlert(client, branchId, {
      kind, level: "watch", duty: null, entityType: "event", entityId: row.id,
      sessionId: row.session_id, tableId: row.table_id, dedupe,
      detail: kind === "assist_ack" ? "Guest assistance has no acknowledgement." : "The bill request has no acknowledgement.",
    }, alertOptions);
    if (opened.created) counts.opened += 1;
  }
  counts.resolved += await resolveMissing(client, branchId, "assist_ack", assist);
  counts.resolved += await resolveMissing(client, branchId, "bill_request", bills);

  const tasks = (await client.query(
    `select id, kind, status, requested_at, table_id
     from restaurant_tasks
     where branch_id = $1 and status not in ('completed', 'cancelled')`,
    [branchId],
  )).rows;
  const cleaning = new Set();
  const tasksOpen = new Set();
  for (const task of tasks) {
    const age = ageSeconds(task.requested_at, now);
    if (age == null) continue;
    const cleaningTask = String(task.kind || "").includes("clean");
    const limit = cleaningTask ? policy.cleaning : policy.task_unresolved;
    if (age < limit) continue;
    const kind = cleaningTask ? "cleaning" : "task_unresolved";
    const dedupe = `${kind}:${task.id}`;
    (cleaningTask ? cleaning : tasksOpen).add(dedupe);
    const opened = await openAlert(client, branchId, {
      kind, level: "watch", duty: null, entityType: "task", entityId: task.id,
      tableId: task.table_id, dedupe,
      detail: cleaningTask ? "Cleaning is still open." : "An employee task is still open.",
    }, alertOptions);
    if (opened.created) counts.opened += 1;
  }
  counts.resolved += await resolveMissing(client, branchId, "cleaning", cleaning);
  counts.resolved += await resolveMissing(client, branchId, "task_unresolved", tasksOpen);

  const reservations = (await client.query(
    `select id, table_id, service_date, service_time::text as service_time, status
     from restaurant_reservations
     where branch_id = $1 and status = 'booked' and service_date = (now() at time zone 'Asia/Riyadh')::date`,
    [branchId],
  )).rows;
  const due = new Set();
  for (const row of reservations) {
    if (!row.service_time) {
      counts.missingTime += 1;
      continue;
    }
    const when = new Date(`${String(row.service_date).slice(0, 10)}T${String(row.service_time).slice(0, 8)}+03:00`).getTime();
    if (!Number.isFinite(when)) {
      counts.missingTime += 1;
      continue;
    }
    const until = Math.round((when - now) / 1000);
    if (until < 0 || until > policy.reservation_approach) continue;
    const dedupe = `reservation_approach:${row.id}`;
    due.add(dedupe);
    const opened = await openAlert(client, branchId, {
      kind: "reservation_approach", level: "watch", duty: null, entityType: "reservation", entityId: row.id,
      tableId: row.table_id, dedupe, detail: "A booked reservation is inside the arrival window.",
    }, alertOptions);
    if (opened.created) counts.opened += 1;
  }
  counts.resolved += await resolveMissing(client, branchId, "reservation_approach", due);

  const courseRows = (await client.query(
    `select i.course, i.course_source, i.status, i.status_at, o.session_id, s.table_id
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     join restaurant_sessions s on s.id = o.session_id and s.status = 'open'
     where i.branch_id = $1 and i.status <> 'cancelled'`,
    [branchId],
  )).rows;
  const gaps = courseGaps(courseRows.map((row) => ({
    course: row.course,
    courseSource: row.course_source,
    status: row.status,
    statusAt: row.status_at,
    sessionId: row.session_id,
    tableId: row.table_id,
  })));
  counts.courseDelivery = gaps.status;
  const incompleteCourses = new Set();
  for (const group of gaps.incomplete) {
    const dedupe = `course_incomplete:${group.sessionId}:${group.course}`;
    incompleteCourses.add(dedupe);
    const opened = await openAlert(client, branchId, {
      kind: "course_incomplete",
      level: "watch",
      duty: null,
      entityType: "session",
      entityId: group.sessionId,
      sessionId: group.sessionId,
      tableId: group.tableId,
      dedupe,
      observedAt: group.oldest ? new Date(group.oldest).toISOString() : null,
      detail: `${group.course} has served items and items that are not served. The course was recorded on the order.`,
    }, alertOptions);
    if (opened.created) counts.opened += 1;
  }
  counts.resolved += await resolveMissing(client, branchId, "course_incomplete", incompleteCourses);

  await client.query(
    `update restaurant_checklist_runs
     set status = 'missed'
     where branch_id = $1 and status = 'open'
       and due_at < (date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh')`,
    [branchId],
  );
  const checklistRuns = (await client.query(
    `select r.id, r.due_at, t.name, t.escalate_seconds
     from restaurant_checklist_runs r
     join restaurant_checklist_templates t on t.id = r.template_id
     where r.branch_id = $1 and r.status = 'open' and r.due_at < now()`,
    [branchId],
  )).rows;
  const overdueLists = new Set();
  for (const run of checklistRuns) {
    const age = ageSeconds(run.due_at, now);
    if (age == null || age < Number(run.escalate_seconds)) continue;
    const dedupe = `checklist_overdue:${run.id}`;
    overdueLists.add(dedupe);
    const opened = await openAlert(client, branchId, {
      kind: "checklist_overdue",
      level: "supervisor",
      duty: "supervisor",
      entityType: "checklist",
      entityId: run.id,
      dedupe,
      observedAt: run.due_at,
      detail: `${run.name} is still open after its escalation time.`,
    }, alertOptions);
    if (opened.created) counts.opened += 1;
  }
  counts.resolved += await resolveMissing(client, branchId, "checklist_overdue", overdueLists);

  const alerts = (await client.query(
    `select id, kind, level, entity_type, entity_id, session_id, table_id, opened_at, resolved_at, assignee_email, detail
     from restaurant_service_alerts where branch_id = $1
     order by resolved_at nulls first, opened_at desc limit 80`,
    [branchId],
  )).rows;
  return { ok: true, policy, counts, alerts, courseDelivery: counts.courseDelivery };
}

export async function savePolicy(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.includes("manager")) return { ok: false, reason: "role_forbidden" };
  const updates = body?.policy || {};
  await ensurePolicy(client, session.branchId);
  for (const key of Object.keys(updates)) {
    if (!POLICY_KEYS.includes(key)) return { ok: false, reason: "policy_unknown" };
    const seconds = Number(updates[key]);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) return { ok: false, reason: "policy_invalid" };
    await client.query(
      `update restaurant_service_policy set seconds = $3, updated_by = $4, updated_at = now()
       where branch_id = $1 and key = $2`,
      [session.branchId, key, seconds, session.email],
    );
  }
  return { ok: true, policy: await policyMap(client, session.branchId) };
}

export async function reassignAlert(client, session, body) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.includes("manager")) return { ok: false, reason: "role_forbidden" };
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email) return { ok: false, reason: "assignee_required" };
  const alert = (await client.query(
    "select * from restaurant_service_alerts where id = $1 and branch_id = $2 and resolved_at is null",
    [body.alertId, session.branchId],
  )).rows[0];
  if (!alert) return { ok: false, reason: "alert_not_open" };
  const person = (await client.query(
    "select 1 from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2",
    [email, session.branchId],
  )).rows[0];
  if (!person) return { ok: false, reason: "assignee_not_in_branch" };
  await client.query("update restaurant_service_alerts set assignee_email = $2 where id = $1", [alert.id, email]);
  await publishEvent(client, {
    branchId: session.branchId,
    kind: "new_staff_task",
    assigneeEmail: email,
    tableId: alert.table_id,
    sessionId: alert.session_id,
    dedupeKey: `reassign:${alert.id}:${email}`,
    payload: { alertId: alert.id, kind: alert.kind },
  });
  return { ok: true };
}

export async function sessionTimeline(client, session, sessionId, { guest = false } = {}) {
  const duties = guest ? [] : await dutiesOf(client, session.email, session.branchId);
  if (!guest && !duties.length && session.role !== "cashier" && session.role !== "host") {
    const grant = (await client.query(
      "select role from restaurant_staff_grants where lower(email) = lower($1) and branch_id = $2 and revoked_at is null",
      [session.email, session.branchId],
    )).rows[0];
    if (!grant) return { ok: false, reason: "role_forbidden" };
  }
  const row = (await client.query(
    `select s.id, s.created_at, s.status, s.table_id, r.id as reservation_id, r.created_at as reserved_at, r.status as reservation_status
     from restaurant_sessions s
     left join restaurant_reservations r on r.id = s.reservation_id
     where s.id = $1 and s.branch_id = $2`,
    [sessionId, session.branchId],
  )).rows[0];
  if (!row) return { ok: false, reason: "session_not_found" };
  const steps = [];
  if (row.reserved_at) steps.push({ kind: "reservation_created", at: row.reserved_at });
  if (row.created_at) steps.push({ kind: "seated", at: row.created_at });
  const events = (await client.query(
    "select kind, created_at from restaurant_events where branch_id = $1 and session_id = $2 order by created_at",
    [session.branchId, sessionId],
  )).rows;
  events.forEach((event) => steps.push({ kind: event.kind, at: event.created_at }));
  const transitions = (await client.query(
    `select t.status, t.recorded_at, t.actor_email
     from restaurant_item_transitions t
     where t.branch_id = $1 and t.session_id = $2
     order by t.recorded_at`,
    [session.branchId, sessionId],
  )).rows;
  transitions.forEach((item) => steps.push({
    kind: `item_${item.status}`,
    at: item.recorded_at,
    actor: guest ? null : item.actor_email,
  }));
  const payments = (await client.query(
    `select p.amount_minor, p.created_at, p.actor_email
     from restaurant_payments p
     join restaurant_bills b on b.id = p.bill_id
     where b.session_id = $1 and b.branch_id = $2
     order by p.created_at`,
    [sessionId, session.branchId],
  )).rows;
  payments.forEach((payment) => steps.push({
    kind: "payment",
    at: payment.created_at,
    amountMinor: payment.amount_minor,
    actor: guest ? null : payment.actor_email,
    simulated: true,
  }));
  steps.sort((left, right) => new Date(left.at) - new Date(right.at));
  return {
    ok: true,
    sessionId,
    status: row.status,
    tableId: guest ? null : row.table_id,
    steps,
    courseDelivery: "not_recorded",
  };
}

export async function servicePerformance(client, session) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!duties.includes("manager")) return { ok: false, reason: "role_forbidden" };
  const rows = (await client.query(
    `select item_id, status, min(recorded_at) as at
     from restaurant_item_transitions
     where branch_id = $1
     group by item_id, status`,
    [session.branchId],
  )).rows;
  const byItem = new Map();
  rows.forEach((row) => {
    const current = byItem.get(row.item_id) || {};
    current[row.status] = row.at;
    byItem.set(row.item_id, current);
  });
  const accept = [];
  const prep = [];
  const collect = [];
  byItem.forEach((item) => {
    const accepted = item.confirmed || item.preparing;
    const queued = item.queued;
    const acceptedSeconds = pairSeconds(queued, accepted);
    if (acceptedSeconds != null) accept.push(acceptedSeconds);
    const prepared = pairSeconds(accepted, item.ready);
    if (prepared != null) prep.push(prepared);
    const collected = pairSeconds(item.ready, item.served);
    if (collected != null) collect.push(collected);
  });
  const assist = (await client.query(
    `select extract(epoch from (n.acked_at - n.created_at)) as seconds
     from restaurant_notifications n
     join restaurant_events e on e.id = n.event_id
     where n.branch_id = $1 and e.kind = 'guest_assistance' and n.acked_at is not null`,
    [session.branchId],
  )).rows.map((row) => Number(row.seconds));
  const cleaning = (await client.query(
    `select extract(epoch from (completed_at - requested_at)) as seconds
     from restaurant_tasks
     where branch_id = $1 and kind like 'clean%' and completed_at is not null`,
    [session.branchId],
  )).rows.map((row) => Number(row.seconds));
  const completed = (await client.query(
    "select count(*)::int as count from restaurant_tasks where branch_id = $1 and status = 'completed'",
    [session.branchId],
  )).rows[0].count;
  const people = (await client.query(
    `select email, count(distinct section_id)::int as sections
     from restaurant_section_staff ss
     join restaurant_sections s on s.id = ss.section_id
     where s.branch_id = $1
     group by email`,
    [session.branchId],
  )).rows;
  const payments = (await client.query(
    `select actor_email, count(*)::int as payments, coalesce(sum(amount_minor), 0)::int as amount_minor
     from restaurant_payments where branch_id = $1
     group by actor_email`,
    [session.branchId],
  )).rows;
  return {
    ok: true,
    branchId: session.branchId,
    acceptance: averageSeconds(accept),
    preparation: averageSeconds(prep),
    collection: averageSeconds(collect),
    assistance: averageSeconds(assist.filter((value) => Number.isFinite(value))),
    cleaning: averageSeconds(cleaning.filter((value) => Number.isFinite(value))),
    tasksCompleted: completed,
    sectionAssignments: people,
    paymentsRecordedBy: payments.map((row) => ({
      email: row.actor_email,
      payments: row.payments,
      amountMinor: row.amount_minor,
      attribution: row.actor_email ? "payment_recorder" : "unattributed",
    })),
    note: "Kitchen delay is not subtracted from a person. No performance score is calculated. Items without both timestamps are excluded.",
  };
}

export async function serviceHealth(client, session) {
  const duties = await dutiesOf(client, session.email, session.branchId);
  if (!manages(duties)) return { ok: false, reason: "role_forbidden" };
  const db = (await client.query("select 1 as ok")).rows[0].ok === 1;
  let guestOrdering = null;
  let guestPayments = null;
  try {
    const flags = (await client.query(
      "select guest_ordering_enabled, guest_payments_enabled from restaurant_owner_settings limit 1",
    )).rows[0];
    guestOrdering = flags ? flags.guest_ordering_enabled === true : null;
    guestPayments = flags ? flags.guest_payments_enabled === true : null;
  } catch {
    guestOrdering = null;
    guestPayments = null;
  }
  const failed = (await client.query(
    "select count(*)::int as count from restaurant_incidents where branch_id = $1 and kind = 'payment_rejected'",
    [session.branchId],
  )).rows[0].count;
  const pending = (await client.query(
    "select count(*)::int as count from restaurant_service_alerts where branch_id = $1 and resolved_at is null",
    [session.branchId],
  )).rows[0].count;
  const notices = (await client.query(
    "select count(*)::int as count from restaurant_notifications where branch_id = $1 and acked_at is null",
    [session.branchId],
  )).rows[0].count;
  return {
    ok: true,
    environment: process.env.RESTAURANT_AUTH_MODE === "supabase" ? "hosted" : "local_demo",
    production: false,
    api: "up",
    database: db ? "up" : "down",
    events: process.env.RESTAURANT_AUTH_MODE === "supabase" ? "poll" : "listen",
    notificationsUnacknowledged: notices,
    guestOrdering,
    guestPayments,
    paymentSimulation: true,
    paymentCaptured: false,
    foodics: "not_live",
    pendingAlerts: pending,
    rejectedPayments: failed,
    monitor: (await client.query(
      "select enabled, interval_seconds, baseline_at, last_run_at, last_error, paused_at from restaurant_service_monitor where branch_id = $1",
      [session.branchId],
    )).rows[0] || null,
  };
}

export async function recordItemTransitions(client, orderId, station, actor, itemId = null) {
  await client.query(
    `insert into restaurant_item_transitions (branch_id, item_id, session_id, status, actor_email)
     select i.branch_id, i.id, o.session_id, i.status, $2
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     where i.order_id = $1
       and ($3::text is null or i.station_code = $3)
       and ($4::uuid is null or i.id = $4::uuid)`,
    [orderId, actor, station || null, itemId],
  );
}

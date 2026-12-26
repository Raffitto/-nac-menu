import { randomBytes } from "node:crypto";
import { audience, canChangeTask, planSection, readyEventKind, taskDuty } from "../../src/restaurant/connected/routing.js";

function id(prefix) {
  return `${prefix}-${randomBytes(8).toString("hex")}`;
}

async function context(client, branchId) {
  const duties = (await client.query(
    "select email, branch_id, duty from restaurant_staff_duties where branch_id = $1",
    [branchId],
  )).rows;
  const staffMap = new Map();
  duties.forEach((row) => {
    const key = row.email;
    const current = staffMap.get(key) || { email: row.email, branchId: row.branch_id, duties: [] };
    current.duties.push(row.duty);
    staffMap.set(key, current);
  });
  const assignments = (await client.query(
    `select ss.email, ss.kind, s.branch_id, array_agg(tb.table_id) as table_ids
     from restaurant_section_staff ss
     join restaurant_sections s on s.id = ss.section_id and s.active = true
     join restaurant_section_tables tb on tb.section_id = s.id
     where s.branch_id = $1
     group by ss.email, ss.kind, s.branch_id`,
    [branchId],
  )).rows.map((row) => ({
    email: row.email,
    branchId: row.branch_id,
    kind: row.kind,
    tableIds: row.table_ids || [],
  }));
  return { staff: [...staffMap.values()], assignments };
}

export async function publishEvent(client, event) {
  const branchId = event.branchId;
  const dedupe = String(event.dedupeKey || `${event.kind}:${event.sessionId || event.tableId || id("once")}`);
  const existing = (await client.query(
    "select id from restaurant_events where branch_id = $1 and dedupe_key = $2",
    [branchId, dedupe],
  )).rows[0];
  if (existing) return { ok: true, duplicate: true, eventId: existing.id };
  const eventId = id("event");
  await client.query(
    `insert into restaurant_events (id, branch_id, kind, dedupe_key, table_id, session_id, payload)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [eventId, branchId, event.kind, dedupe, event.tableId || null, event.sessionId || null, JSON.stringify(event.payload || {})],
  );
  const { staff, assignments } = await context(client, branchId);
  const people = audience({ staff, assignments, event: { ...event, branchId } });
  if (people.length) {
    await client.query(
      `select restaurant_add_notification(notice_id, $2, $3, person.email, person.duty)
       from jsonb_to_recordset($1::jsonb) as person(email text, duty text)
       cross join lateral (select 'notice-' || md5(person.email || person.duty || $2) as notice_id) ids`,
      [JSON.stringify(people.map((person) => ({ email: person.email, duty: person.duty }))), eventId, branchId],
    );
  }
  await client.query("select pg_notify('restaurant_service', $1)", [JSON.stringify({ branchId, eventId, kind: event.kind })]);
  return { ok: true, duplicate: false, eventId, delivered: people.length };
}

export async function actorDuties(client, email, branchId) {
  const rows = (await client.query(
    "select duty from restaurant_staff_duties where lower(email) = lower($1) and branch_id = $2",
    [email, branchId],
  )).rows;
  return { email, branchId, duties: rows.map((row) => row.duty) };
}

export async function publishFromAction(client, session, action, payload, acted) {
  if (!acted || acted.ok === false) return null;
  const branchId = session.branchId;
  if (action === "seatParty") {
    const tableId = Array.isArray(payload) ? payload[1] : payload?.primaryTableId;
    return publishEvent(client, {
      branchId,
      kind: "guest_seated",
      tableId,
      sessionId: acted.sessionId || null,
      dedupeKey: `guest_seated:${acted.sessionId || tableId}`,
      payload: { tableId },
    });
  }
  if (action === "setKitchenStatus" && payload?.[1] === "ready") {
    const kind = readyEventKind(payload[2]);
    const order = (await client.query(
      `select o.session_id, s.table_id
       from restaurant_orders o
       join restaurant_sessions s on s.id = o.session_id
       where o.id = $1`,
      [payload[0]],
    )).rows[0];
    return publishEvent(client, {
      branchId,
      kind,
      tableId: order?.table_id || null,
      sessionId: order?.session_id || null,
      dedupeKey: `${kind}:${payload[0]}:${payload[2] || "pass"}`,
      payload: { station: payload[2] || null },
    });
  }
  if (action === "recordSimulatedPayment") {
    const body = Array.isArray(payload) ? payload[1] || {} : payload || {};
    const bill = (await client.query(
      "select id, session_id from restaurant_bills where id = $1 or session_id = $1 order by created_at limit 1",
      [body.billId || body.sessionId],
    )).rows[0];
    if (!bill) return null;
    const due = (await client.query(
      `select b.gross_minor, coalesce(sum(p.amount_minor), 0)::int as paid
       from restaurant_bills b
       left join restaurant_payments p on p.bill_id = b.id
       where b.id = $1
       group by b.gross_minor`,
      [bill.id],
    )).rows[0];
    if (!due || due.gross_minor == null || Number(due.paid) < Number(due.gross_minor)) return null;
    const table = (await client.query("select table_id from restaurant_sessions where id = $1", [bill.session_id])).rows[0];
    return publishEvent(client, {
      branchId,
      kind: "payment_completed",
      tableId: table?.table_id || null,
      sessionId: bill.session_id,
      dedupeKey: `payment_completed:${bill.id}`,
      payload: { billId: bill.id, simulated: true },
    });
  }
  if (action === "finalizeBill") {
    const billId = payload?.billId || payload;
    const bill = (await client.query(
      `select b.id, b.session_id, b.gross_minor, coalesce(sum(p.amount_minor), 0)::int as paid, s.table_id
       from restaurant_bills b
       left join restaurant_payments p on p.bill_id = b.id
       left join restaurant_sessions s on s.id = b.session_id
       where b.id = $1
       group by b.id, s.table_id`,
      [billId],
    )).rows[0];
    if (!bill || bill.gross_minor == null || Number(bill.paid) < Number(bill.gross_minor)) return null;
    return publishEvent(client, {
      branchId,
      kind: "payment_completed",
      tableId: bill.table_id,
      sessionId: bill.session_id,
      dedupeKey: `payment_completed:${bill.id}`,
      payload: { billId: bill.id, simulated: true },
    });
  }
  if (action === "markLeft") {
    const reservationId = Array.isArray(payload) ? payload[0] : payload?.reservationId;
    const sessionRow = (await client.query(
      "select id, table_id from restaurant_sessions where reservation_id = $1 order by revision desc limit 1",
      [reservationId],
    )).rows[0];
    const clean = acted?.turnover === "cleaning";
    await publishEvent(client, {
      branchId,
      kind: "table_vacated",
      tableId: sessionRow?.table_id || null,
      sessionId: sessionRow?.id || null,
      dedupeKey: `table_vacated:${sessionRow?.id || reservationId}`,
      payload: { turnover: clean ? "cleaning" : "immediate" },
    });
    if (sessionRow?.id) {
      const joined = (await client.query(
        "select table_id from restaurant_session_tables where session_id = $1",
        [sessionRow.id],
      )).rows.map((row) => row.table_id);
      const tableIds = [...new Set(joined.length ? joined : [sessionRow.table_id].filter(Boolean))];
      for (const tableId of tableIds) {
        let taskId = null;
        if (clean) {
          const existing = (await client.query(
            `select id from restaurant_tasks
             where branch_id = $1 and kind = 'clean_table' and table_id = $2
               and status not in ('completed', 'cancelled')
             limit 1`,
            [branchId, tableId],
          )).rows[0];
          if (existing) {
            taskId = existing.id;
          } else {
            const created = await createTask(client, session, {
              kind: "clean_table",
              tableId,
              location: `Table ${tableId}`,
              priority: "high",
              notes: "Guest left. Clean the table.",
            });
            taskId = created.taskId || null;
            await publishEvent(client, {
              branchId,
              kind: "table_cleaning_requested",
              tableId,
              sessionId: sessionRow.id,
              dedupeKey: `table_cleaning_requested:${sessionRow.id}:${tableId}`,
              payload: { tableId },
            });
          }
          await client.query("select restaurant_set_table_hold($1, $2)", [tableId, "cleaning"]);
        }
        await client.query(
          `insert into restaurant_turnover
            (id, branch_id, session_id, table_id, phase, departed_at, cleaning_requested_at, ready_at, task_id)
           values ($1, $2, $3, $4, $5, now(), case when $6 then now() else null end, case when $6 then null else now() end, $7)
           on conflict (branch_id, session_id, table_id) do nothing`,
          [`turn-${sessionRow.id}-${tableId}`, branchId, sessionRow.id, tableId, clean ? "cleaning" : "ready", clean, taskId],
        );
      }
    }
    return { ok: true };
  }
  if (action === "setTableHold" && (payload?.[1] == null || payload?.[1] === "")) {
    return publishEvent(client, {
      branchId,
      kind: "table_ready",
      tableId: payload[0],
      dedupeKey: `table_ready:${payload[0]}:${Date.now()}`,
      payload: { tableId: payload[0] },
    });
  }
  return null;
}

export async function inbox(client, session) {
  const actor = await actorDuties(client, session.email, session.branchId);
  const manages = actor.duties.includes("manager") || actor.duties.includes("supervisor");
  const notifications = (await client.query(
    `select n.id, n.email, n.duty, n.read_at, n.acked_at, n.created_at, e.kind, e.table_id, e.session_id, e.payload
     from restaurant_notifications n
     join restaurant_events e on e.id = n.event_id
     where n.branch_id = $1 and ($2::bool or lower(n.email) = lower($3))
     order by n.created_at desc
     limit 80`,
    [session.branchId, manages, session.email],
  )).rows;
  const tasks = (await client.query(
    `select * from restaurant_tasks
     where branch_id = $1
       and (
         $2::bool
         or lower(requester_email) = lower($3)
         or lower(assignee_email) = lower($3)
         or assignee_email is null
       )
     order by requested_at desc
     limit 80`,
    [session.branchId, manages, session.email],
  )).rows;
  const sections = (await client.query(
    `select s.id, s.name, s.shift_date,
            coalesce(json_agg(distinct tb.table_id) filter (where tb.table_id is not null), '[]') as tables,
            coalesce(json_agg(distinct jsonb_build_object('email', sf.email, 'kind', sf.kind)) filter (where sf.email is not null), '[]') as staff
     from restaurant_sections s
     left join restaurant_section_tables tb on tb.section_id = s.id
     left join restaurant_section_staff sf on sf.section_id = s.id
     where s.branch_id = $1 and s.active = true
     group by s.id
     order by s.name`,
    [session.branchId],
  )).rows;
  const tables = (await client.query(
    "select id, label from restaurant_tables where branch_id = $1 and active = true and removed_at is null order by label",
    [session.branchId],
  )).rows;
  const staff = (await client.query(
    `select email, array_agg(duty order by duty) as duties
     from restaurant_staff_duties where branch_id = $1 group by email order by email`,
    [session.branchId],
  )).rows;
  return {
    ok: true,
    actor,
    unread: notifications.filter((row) => !row.read_at && String(row.email).toLowerCase() === String(session.email).toLowerCase()).length,
    notifications,
    tasks,
    sections,
    tables,
    staff,
  };
}

export async function acknowledge(client, session, notificationId) {
  const updated = await client.query(
    `update restaurant_notifications
     set acked_at = coalesce(acked_at, now()), read_at = coalesce(read_at, now())
     where id = $1 and branch_id = $2 and lower(email) = lower($3)
     returning id`,
    [notificationId, session.branchId, session.email],
  );
  if (!updated.rows[0]) return { ok: false, reason: "notification_not_found" };
  return { ok: true };
}

export async function markRead(client, session) {
  await client.query(
    `update restaurant_notifications set read_at = coalesce(read_at, now())
     where branch_id = $1 and lower(email) = lower($2) and read_at is null`,
    [session.branchId, session.email],
  );
  return { ok: true };
}

export async function createTask(client, session, body) {
  const actor = await actorDuties(client, session.email, session.branchId);
  if (!actor.duties.length) return { ok: false, reason: "role_forbidden" };
  const kind = String(body.kind || "");
  if (!taskDuty(kind) && kind !== "general") return { ok: false, reason: "task_kind_unknown" };
  const taskId = id("task");
  const assignee = body.assigneeEmail ? String(body.assigneeEmail).toLowerCase() : null;
  await client.query(
    `insert into restaurant_tasks
      (id, branch_id, kind, status, priority, requester_email, assignee_email, location, table_id, notes, assigned_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, case when $7::text is null then null else now() end)`,
    [
      taskId,
      session.branchId,
      kind,
      assignee ? "assigned" : "requested",
      body.priority === "high" ? "high" : "normal",
      session.email,
      assignee,
      body.location || null,
      body.tableId || null,
      body.notes || null,
    ],
  );
  await publishEvent(client, {
    branchId: session.branchId,
    kind: "new_staff_task",
    tableId: body.tableId || null,
    assigneeEmail: assignee,
    duty: assignee ? null : taskDuty(kind),
    dedupeKey: `new_staff_task:${taskId}`,
    payload: { taskId, kind },
  });
  return { ok: true, taskId };
}

export async function changeTask(client, session, body) {
  const actor = await actorDuties(client, session.email, session.branchId);
  const task = (await client.query("select * from restaurant_tasks where id = $1 and branch_id = $2", [body.taskId, session.branchId])).rows[0];
  if (!task) return { ok: false, reason: "task_not_found" };
  const view = {
    branchId: task.branch_id,
    kind: task.kind,
    status: task.status,
    requesterEmail: task.requester_email,
    assigneeEmail: task.assignee_email,
  };
  if (!canChangeTask({ actor, task: view, to: body.to })) return { ok: false, reason: "role_forbidden" };
  const assignee = body.to === "assigned" ? String(body.assigneeEmail || "").toLowerCase() : task.assignee_email;
  if (body.to === "assigned" && !assignee) return { ok: false, reason: "assignee_required" };
  const stamp = {
    assigned: "assigned_at",
    accepted: "accepted_at",
    in_progress: "started_at",
    completed: "completed_at",
    cancelled: "cancelled_at",
    escalated: "escalated_at",
  }[body.to];
  await client.query(
    `update restaurant_tasks
     set status = $2, assignee_email = $3, notes = coalesce($4, notes), ${stamp} = now()
     where id = $1`,
    [task.id, body.to, assignee, body.notes || null],
  );
  if (body.to === "completed" && task.kind === "clean_table" && task.table_id) {
    await client.query("select restaurant_mark_table_ready($1)", [task.table_id]);
    await client.query(
      `update restaurant_turnover
       set phase = 'ready', ready_at = coalesce(ready_at, now())
       where branch_id = $1 and table_id = $2 and ready_at is null`,
      [session.branchId, task.table_id],
    );
    await publishEvent(client, {
      branchId: session.branchId,
      kind: "table_ready",
      tableId: task.table_id,
      dedupeKey: `table_ready:${task.id}`,
      payload: { tableId: task.table_id },
    });
  }
  return { ok: true };
}

export async function saveSection(client, session, body) {
  const actor = await actorDuties(client, session.email, session.branchId);
  if (!actor.duties.includes("manager") && !actor.duties.includes("supervisor")) {
    return { ok: false, reason: "role_forbidden" };
  }
  const published = (await client.query(
    "select id from restaurant_tables where branch_id = $1 and active = true and removed_at is null",
    [session.branchId],
  )).rows.map((row) => row.id);
  const plan = planSection({
    name: body.name,
    tableIds: body.tableIds || [],
    publishedTableIds: published,
    assignments: body.assignments || [],
  });
  if (!plan.ok) return plan;
  const sectionId = body.id || id("section");
  await client.query(
    `insert into restaurant_sections (id, branch_id, name, created_by)
     values ($1, $2, $3, $4)
     on conflict (id) do update set name = excluded.name, active = true`,
    [sectionId, session.branchId, plan.name, session.email],
  );
  await client.query("delete from restaurant_section_tables where section_id = $1", [sectionId]);
  await client.query("delete from restaurant_section_staff where section_id = $1", [sectionId]);
  for (const tableId of plan.tableIds) {
    await client.query(
      "insert into restaurant_section_tables (section_id, table_id) values ($1, $2)",
      [sectionId, tableId],
    );
  }
  for (const row of plan.assignments) {
    await client.query(
      "insert into restaurant_section_staff (section_id, email, kind) values ($1, $2, $3)",
      [sectionId, row.email, row.kind],
    );
  }
  return { ok: true, sectionId };
}

export async function signal(client, session, body) {
  const allowed = new Set([
    "bill_requested",
    "order_delayed",
    "manager_requested",
    "product_unavailable",
    "drinks_ready",
    "dessert_ready",
  ]);
  if (!allowed.has(body.kind)) return { ok: false, reason: "event_not_allowed" };
  const actor = await actorDuties(client, session.email, session.branchId);
  if (!actor.duties.length) return { ok: false, reason: "role_forbidden" };
  return publishEvent(client, {
    branchId: session.branchId,
    kind: body.kind,
    tableId: body.tableId || null,
    sessionId: body.sessionId || null,
    dedupeKey: body.dedupeKey || `${body.kind}:${body.sessionId || body.tableId || id("signal")}`,
    payload: { note: body.note || null, by: session.email },
  });
}

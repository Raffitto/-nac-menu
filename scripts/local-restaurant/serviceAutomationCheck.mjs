/**
 * Isolated automation proof. The transaction rolls back.
 */
import pg from "pg";
import { evaluateService } from "./serviceIntelligence.mjs";
import { registerPush, queuePushAttempt, runBranch } from "./serviceAutomation.mjs";

const client = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: process.env.LOCAL_DB_NAME,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});

function fail(name, detail = "") {
  throw new Error(`${name} ${detail}`.trim());
}

await client.connect();
try {
  await client.query("begin");
  await client.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
  await client.query("select set_config('nac.branch', 'khobar', true)");
  const before = Number((await client.query(
    "select count(*)::int as count from restaurant_events where branch_id = 'khobar' and kind = 'service_escalation'",
  )).rows[0].count);
  await client.query(
    `insert into restaurant_service_monitor (branch_id, baseline_at, last_run_at)
     values ('khobar', null, null)
     on conflict (branch_id) do update set baseline_at = null, last_run_at = null, paused_at = null, enabled = true`,
  );
  const first = await runBranch(client, { email: "manager.khobar@nac.test", branchId: "khobar", force: true });
  if (!first.baseline) fail("baseline", JSON.stringify(first));
  const during = Number((await client.query(
    "select count(*)::int as count from restaurant_events where branch_id = 'khobar' and kind = 'service_escalation'",
  )).rows[0].count);
  if (during !== before) fail("baseline notified", `${during - before}`);
  const second = await runBranch(client, { email: "manager.khobar@nac.test", branchId: "khobar", force: true });
  if (second.baseline) fail("second baseline");
  const after = Number((await client.query(
    "select count(*)::int as count from restaurant_events where branch_id = 'khobar' and kind = 'service_escalation'",
  )).rows[0].count);
  if (after !== before) fail("historical notify", `${after - before}`);

  const order = (await client.query(
    `select o.id from restaurant_orders o
     join restaurant_sessions s on s.id = o.session_id
     where s.branch_id = 'khobar' and s.status = 'open' limit 1`,
  )).rows[0];
  if (!order) fail("open order");
  const item = (await client.query(
    `select id from restaurant_submit_priced_item(
      $1, 'course-check', 'Course check', 1, '', null, 'course-check-key', 1000, '[]'::jsonb, 1000, 1000, 'SAR', null, null
    )`,
    [order.id],
  )).rows[0];
  await client.query(
    "update restaurant_order_items set course = 'Mains', course_source = 'recorded', status = 'served' where id = $1",
    [item.id],
  );
  const secondItem = (await client.query(
    `select id from restaurant_submit_priced_item(
      $1, 'course-check-2', 'Course check open', 1, '', null, 'course-check-key-2', 1000, '[]'::jsonb, 1000, 1000, 'SAR', null, null
    )`,
    [order.id],
  )).rows[0];
  await client.query(
    "update restaurant_order_items set course = 'Mains', course_source = 'recorded', status = 'ready' where id = $1",
    [secondItem.id],
  );
  const evaluated = await evaluateService(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, { notify: false });
  if (evaluated.courseDelivery !== "recorded") fail("course delivery", evaluated.courseDelivery);
  const incomplete = (await client.query(
    "select id from restaurant_service_alerts where branch_id = 'khobar' and kind = 'course_incomplete' and resolved_at is null and entity_id = (select session_id from restaurant_orders where id = $1)",
    [order.id],
  )).rows[0];
  if (!incomplete) fail("incomplete course");

  const template = "check-auto-proof";
  await client.query(
    `insert into restaurant_checklist_templates
      (id, branch_id, name, kind, duty, active, schedule_times, escalate_seconds, created_by)
     values ($1, 'khobar', 'Proof', 'opening', 'manager', true, '{08:00}', 60, 'manager.khobar@nac.test')`,
    [template],
  );
  await client.query(
    "insert into restaurant_checklist_template_items (id, template_id, branch_id, label) values ('check-auto-item', $1, 'khobar', 'Owner defined')",
    [template],
  );
  await client.query(
    `insert into restaurant_checklist_runs (id, branch_id, template_id, slot, due_at, status)
     values ('run-overdue', 'khobar', $1, 'proof-overdue', now() - interval '2 hours', 'open')`,
    [template],
  );
  await client.query(
    `insert into restaurant_checklist_runs (id, branch_id, template_id, slot, due_at, status)
     values ('run-missed', 'khobar', $1, 'proof-missed', now() - interval '2 days', 'open')`,
    [template],
  );
  await evaluateService(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, { notify: false });
  const overdue = (await client.query(
    "select id from restaurant_service_alerts where dedupe_key = 'checklist_overdue:run-overdue' and resolved_at is null",
  )).rows[0];
  const missed = (await client.query("select status from restaurant_checklist_runs where id = 'run-missed'")).rows[0];
  if (!overdue) fail("overdue checklist");
  if (missed?.status !== "missed") fail("missed checklist", missed?.status);

  const push = await registerPush(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, {
    endpoint: "https://example.test/nac-push",
    p256dh: "key",
    auth: "auth",
  });
  if (!push.ok || push.delivered !== false) fail("push register", JSON.stringify(push));
  const again = await registerPush(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, {
    endpoint: "https://example.test/nac-push",
    p256dh: "key",
    auth: "auth",
  });
  if (!again.duplicate) fail("push duplicate");
  const insecure = await registerPush(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, {
    endpoint: "http://example.test/nac-push",
    p256dh: "key",
    auth: "auth",
  });
  if (insecure.reason !== "push_endpoint_rejected") fail("push http", insecure.reason);
  const queued = await queuePushAttempt(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, {
    subscriptionId: push.subscriptionId,
    dedupeKey: "proof",
  });
  const queuedAgain = await queuePushAttempt(client, { email: "manager.khobar@nac.test", branchId: "khobar" }, {
    subscriptionId: push.subscriptionId,
    dedupeKey: "proof",
  });
  if (queued.status !== "not_sent" || queuedAgain.duplicate !== true) fail("push delivery", JSON.stringify({ queued, queuedAgain }));
  const otherBranch = await evaluateService(client, { email: "manager.khobar@nac.test", branchId: "riyadh" });
  if (otherBranch.ok) fail("branch isolation");
  await client.query("rollback");
  process.stdout.write(`${JSON.stringify({ ok: true, persisted: false })}\n`);
} catch (error) {
  await client.query("rollback");
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
} finally {
  await client.end();
}

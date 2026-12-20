import fs from "fs";
import path from "path";
import pg from "pg";

function readLocalEnv() {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

async function ensureDrawerStaff(db) {
  await db.query(
    `insert into restaurant_staff_grants (email, branch_id, role)
     values ('cashier.khobar@nac.test', 'khobar', 'cashier'),
            ('waiter.khobar@nac.test', 'khobar', 'waiter')
     on conflict (email, branch_id, role) do update set revoked_at = null`,
  );
}

function client(env, user, password) {
  return new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user,
    password,
    connectionTimeoutMillis: 2000,
  });
}

async function cleanup(admin) {
  await admin.query("rollback").catch(() => {});
  await admin.query(`delete from restaurant_audit_events where entity_id in (
    select id::text from restaurant_drawer_entries where bill_id = 'synthetic-64-bill'
  )`);
  await admin.query(`delete from restaurant_incidents where reason = 'synthetic race' or entity_id in (
    select id::text from restaurant_drawer_entries where bill_id = 'synthetic-64-bill'
  )`);
  await admin.query("delete from restaurant_drawer_entries where bill_id = 'synthetic-64-bill'");
  await admin.query("delete from restaurant_payments where bill_id = 'synthetic-64-bill'");
  await admin.query("delete from restaurant_order_items where order_id = 'synthetic-64-order'");
  await admin.query("delete from restaurant_orders where id = 'synthetic-64-order'");
  await admin.query("delete from restaurant_bills where id = 'synthetic-64-bill'");
  await admin.query("delete from restaurant_sessions where id = 'synthetic-64-session'");
  await admin.query("delete from restaurant_tables where id = 'synthetic-64-table'");
}

test("concurrent refunds cannot exceed the payment and the api role cannot edit it", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  const api = client(env, "nac_restaurant_api", env.LOCAL_API_ROLE_PASSWORD);
  const left = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  const right = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  await admin.connect();
  await api.connect();
  await left.connect();
  await right.connect();
  const before = (await admin.query("select count(*)::int as n from restaurant_payments")).rows[0].n;
  try {
    await ensureDrawerStaff(admin);
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-64-table', 'khobar', '64')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-64-session', 'khobar', 'synthetic-64-table', 'open')");
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-64-bill', 'khobar', 'synthetic-64-session', 'open')");
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('synthetic-64-order', 'synthetic-64-session', 'khobar', 'open')");
    await admin.query(`insert into restaurant_order_items
      (order_id, branch_id, item_name, quantity, base_unit_minor, unit_minor, line_minor, currency, priced_at, status)
      values ('synthetic-64-order', 'khobar', 'Latte', 1, 2400, 2400, 2400, 'SAR', now(), 'served')`);
    await admin.query(`insert into restaurant_order_items
      (order_id, branch_id, item_name, quantity, base_unit_minor, unit_minor, line_minor, currency, priced_at, status)
      values ('synthetic-64-order', 'khobar', 'Water', 1, 600, 600, 600, 'SAR', now(), 'queued')`);
    const payment = await admin.query(
      `insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode, idempotency_key)
       values ('khobar', 'synthetic-64-bill', 'cash', 1000, 'cashier.khobar@nac.test', true, 'synthetic-64-pay')
       returning id`,
    );
    await admin.query("commit");
    const paymentId = payment.rows[0].id;

    await api.query("begin");
    await api.query("select set_config('nac.branch', 'khobar', true)");
    await api.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(api.query("update restaurant_payments set amount_minor = 1 where id = $1", [paymentId])).rejects.toThrow(/permission denied/);
    await api.query("rollback");

    await expect(admin.query(
      `insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode, tenant_id)
       values ('khobar', 'synthetic-64-bill', 'cash', 100, 'cashier.khobar@nac.test', true, 'tenant-beta')`,
    )).rejects.toThrow(/tenant_forbidden/);

    async function refund(db) {
      await db.query("begin");
      await db.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
      await db.query("select set_config('nac.branch', 'khobar', true)");
      await db.query("select set_config('nac.tenant', 'nac-local', true)");
      try {
        await db.query(
          "select restaurant_record_drawer_entry('refund', 'cash', 1000, 'synthetic race', $1, null, null, $2)",
          [paymentId, db === left ? "race-left" : "race-right"],
        );
        await db.query("commit");
        return "ok";
      } catch (error) {
        await db.query("rollback");
        return error.message;
      }
    }
    const results = await Promise.all([refund(left), refund(right)]);
    expect(results.filter((row) => row === "ok")).toHaveLength(1);
    expect(results.some((row) => row.includes("refund_exceeds_payment"))).toBe(true);
    const refunds = await admin.query(
      "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_drawer_entries where payment_id = $1 and kind = 'refund'",
      [paymentId],
    );
    expect(refunds.rows[0].minor).toBe(1000);

    const again = await admin.query("select id from restaurant_sessions where id = 'synthetic-64-session' and status = 'open'");
    expect(again.rowCount).toBe(1);
    const items = await admin.query("select count(*)::int as n from restaurant_order_items where order_id = 'synthetic-64-order'");
    expect(items.rows[0].n).toBe(2);
  } finally {
    await cleanup(admin);
    const after = (await admin.query("select count(*)::int as n from restaurant_payments")).rows[0].n;
    expect(after).toBe(before);
    await admin.end();
    await api.end();
    await left.end();
    await right.end();
  }
});

test("a repeated refund key returns the original row and a different key is a new refund", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  const left = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  const right = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  await admin.connect();
  await left.connect();
  await right.connect();
  const marker = "synthetic-13-bill";
  async function wipe() {
    await admin.query("delete from restaurant_audit_events where entity_id in (select id::text from restaurant_drawer_entries where bill_id = $1)", [marker]);
    await admin.query("delete from restaurant_incidents where entity_id in (select id::text from restaurant_drawer_entries where bill_id = $1) or reason = 'synthetic thirteen'", [marker]);
    await admin.query("delete from restaurant_drawer_entries where bill_id = $1", [marker]);
    await admin.query("delete from restaurant_payments where bill_id = $1", [marker]);
    await admin.query("delete from restaurant_bills where id = $1", [marker]);
    await admin.query("delete from restaurant_sessions where id = 'synthetic-13-session'");
    await admin.query("delete from restaurant_tables where id = 'synthetic-13-table'");
  }
  async function refund(db, paymentId, amount, key) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await db.query("select set_config('nac.branch', 'khobar', true)");
    await db.query("select set_config('nac.tenant', 'nac-local', true)");
    try {
      const row = await db.query(
        "select id from restaurant_record_drawer_entry('refund', 'cash', $1, 'synthetic thirteen', $2, 'synthetic-13-session', null, $3)",
        [amount, paymentId, key],
      );
      await db.query("commit");
      return { ok: true, id: row.rows[0].id };
    } catch (error) {
      await db.query("rollback");
      return { ok: false, reason: error.message };
    }
  }
  try {
    await ensureDrawerStaff(admin);
    await wipe();
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-13-table', 'khobar', '13')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-13-session', 'khobar', 'synthetic-13-table', 'open')");
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ($1, 'khobar', 'synthetic-13-session', 'open')", [marker]);
    const payment = await admin.query(
      `insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode, idempotency_key, tenant_id)
       values ('khobar', $1, 'cash', 500, 'cashier.khobar@nac.test', true, 'synthetic-13-pay', 'nac-local')
       returning id`,
      [marker],
    );
    const paymentId = payment.rows[0].id;
    const first = await refund(admin, paymentId, 100, "refund-a");
    const replay = await refund(admin, paymentId, 100, "refund-a");
    expect(first.ok).toBe(true);
    expect(replay.id).toBe(first.id);
    const audits = await admin.query(
      "select count(*)::int as n from restaurant_audit_events where action = 'drawer_entry' and entity_id = $1",
      [first.id],
    );
    expect(audits.rows[0].n).toBe(1);
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await admin.query(
      "select restaurant_record_drawer_entry('refund', 'cash', 100, 'synthetic thirteen', $1, 'synthetic-13-session', null, 'refund-interrupted')",
      [paymentId],
    );
    await admin.query("rollback");
    const afterInterrupt = await refund(admin, paymentId, 100, "refund-interrupted");
    expect(afterInterrupt.ok).toBe(true);
    const second = await refund(admin, paymentId, 100, "refund-b");
    expect(second.ok).toBe(true);
    expect(second.id).not.toBe(first.id);
    const conflict = await refund(admin, paymentId, 200, "refund-a");
    expect(conflict.ok).toBe(false);
    expect(conflict.reason).toMatch(/idempotency_conflict/);
    const over = await refund(admin, paymentId, 400, "refund-over");
    expect(over.ok).toBe(false);
    expect(over.reason).toMatch(/refund_exceeds_payment/);
    const raced = await Promise.all([
      refund(left, paymentId, 100, "refund-race"),
      refund(right, paymentId, 100, "refund-race"),
    ]);
    expect(raced.filter((row) => row.ok).map((row) => row.id)).toEqual([raced[0].id, raced[0].id]);
    const totals = await admin.query(
      "select count(*)::int as n, coalesce(sum(amount_minor), 0)::int as minor from restaurant_drawer_entries where payment_id = $1 and kind = 'refund'",
      [paymentId],
    );
    expect(totals.rows[0]).toEqual({ n: 4, minor: 400 });
    const raceAudits = await admin.query(
      "select count(*)::int as n from restaurant_audit_events where action = 'drawer_entry' and entity_id = $1",
      [raced[0].id],
    );
    expect(raceAudits.rows[0].n).toBe(1);
    const tight = await admin.query(
      `insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode, idempotency_key, tenant_id)
       values ('khobar', $1, 'cash', 100, 'cashier.khobar@nac.test', true, 'synthetic-13-tight', 'nac-local')
       returning id`,
      [marker],
    );
    const capped = await Promise.all([
      refund(left, tight.rows[0].id, 100, "refund-cap-race"),
      refund(right, tight.rows[0].id, 100, "refund-cap-race"),
    ]);
    expect(capped.every((row) => row.ok && row.id === capped[0].id)).toBe(true);
    const tightTotal = await admin.query(
      "select count(*)::int as n, coalesce(sum(amount_minor), 0)::int as minor from restaurant_drawer_entries where payment_id = $1 and kind = 'refund'",
      [tight.rows[0].id],
    );
    expect(tightTotal.rows[0]).toEqual({ n: 1, minor: 100 });
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(admin.query(
      "select restaurant_record_drawer_entry('refund', 'cash', 100, 'synthetic thirteen', $1, null, null, 'refund-waiter')",
      [paymentId],
    )).rejects.toThrow(/role_forbidden/);
    await admin.query("rollback");
  } finally {
    await wipe();
    await admin.end();
    await left.end();
    await right.end();
  }
});

test("a cash reversal is a new drawer row and does not change the original", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  await admin.connect();
  try {
    await ensureDrawerStaff(admin);
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-66-table', 'khobar', '66')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-66-session', 'khobar', 'synthetic-66-table', 'open')");
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-66-bill', 'khobar', 'synthetic-66-session', 'open')");
    const entry = await admin.query(
      `insert into restaurant_drawer_entries (branch_id, bill_id, kind, tender, amount_minor, reason, actor_email)
       values ('khobar', 'synthetic-66-bill', 'cash_in', 'cash', 500, 'synthetic float', 'cashier.khobar@nac.test')
       returning id, amount_minor`,
    );
    await admin.query("commit");
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    const first = await admin.query("select restaurant_reverse_drawer_entry($1, 'synthetic reversal')", [entry.rows[0].id]);
    await admin.query("commit");
    expect(first.rowCount).toBe(1);
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(admin.query("select restaurant_reverse_drawer_entry($1, 'synthetic reversal again')", [entry.rows[0].id])).rejects.toThrow(/reversal_exceeds_entry/);
    await admin.query("rollback");
    const rows = await admin.query(
      "select kind, amount_minor from restaurant_drawer_entries where id = $1 or reverses_entry_id = $1 order by kind",
      [entry.rows[0].id],
    );
    expect(rows.rows).toEqual([
      { kind: "cash_in", amount_minor: 500 },
      { kind: "reversal", amount_minor: 500 },
    ]);
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.query("delete from restaurant_audit_events where detail->>'reverses_entry_id' is not null and branch_id = 'khobar' and created_at > now() - interval '5 minutes'");
    await admin.query("delete from restaurant_drawer_entries where bill_id = 'synthetic-66-bill'");
    await admin.query("delete from restaurant_bills where id = 'synthetic-66-bill'");
    await admin.query("delete from restaurant_sessions where id = 'synthetic-66-session'");
    await admin.query("delete from restaurant_tables where id = 'synthetic-66-table'");
    await admin.end();
  }
});

test("a card payment cannot be refunded as cash", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  await admin.connect();
  try {
    await ensureDrawerStaff(admin);
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-37-table', 'khobar', '37')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-37-session', 'khobar', 'synthetic-37-table', 'open')");
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-37-bill', 'khobar', 'synthetic-37-session', 'open')");
    const payment = await admin.query(
      `insert into restaurant_payments (branch_id, bill_id, method, amount_minor, actor_email, test_mode, idempotency_key, tenant_id)
       values ('khobar', 'synthetic-37-bill', 'card', 1600, 'cashier.khobar@nac.test', true, 'synthetic-37-pay', 'nac-local')
       returning id`,
    );
    await admin.query("commit");
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(admin.query(
      "select restaurant_record_drawer_entry('refund', 'cash', 100, 'wrong tender', $1, 'synthetic-37-session', null, 'refund-wrong-tender')",
      [payment.rows[0].id],
    )).rejects.toThrow(/tender_mismatch/);
    await admin.query("rollback");
    await admin.query("begin");
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await admin.query(
      "select restaurant_record_drawer_entry('refund', 'card', 100, 'matching tender', $1, 'synthetic-37-session', null, 'refund-card-1')",
      [payment.rows[0].id],
    );
    await admin.query(
      "select restaurant_record_drawer_entry('refund', 'card', 100, 'second partial', $1, 'synthetic-37-session', null, 'refund-card-2')",
      [payment.rows[0].id],
    );
    await admin.query("commit");
    const rows = await admin.query(
      "select count(*)::int as n, coalesce(sum(amount_minor), 0)::int as minor from restaurant_drawer_entries where payment_id = $1 and kind = 'refund'",
      [payment.rows[0].id],
    );
    expect(rows.rows[0]).toEqual({ n: 2, minor: 200 });
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.query("delete from restaurant_audit_events where entity_id in (select id::text from restaurant_drawer_entries where bill_id = 'synthetic-37-bill')");
    await admin.query("delete from restaurant_incidents where entity_id in (select id::text from restaurant_drawer_entries where bill_id = 'synthetic-37-bill')");
    await admin.query("delete from restaurant_drawer_entries where bill_id = 'synthetic-37-bill'");
    await admin.query("delete from restaurant_payments where bill_id = 'synthetic-37-bill'");
    await admin.query("delete from restaurant_bills where id = 'synthetic-37-bill'");
    await admin.query("delete from restaurant_sessions where id = 'synthetic-37-session'");
    await admin.query("delete from restaurant_tables where id = 'synthetic-37-table'");
    await admin.end();
  }
});

test("fifty orders cannot be accepted after the dining session closes", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env, "postgres", env.LOCAL_DB_PASSWORD);
  await admin.connect();
  const workers = [];
  let closer;
  const marker = "synthetic-35";
  async function withStaff(db, run, email = "waiter.khobar@nac.test") {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.email', $1, true)", [email]);
    await db.query("select set_config('nac.branch', 'khobar', true)");
    await db.query("select set_config('nac.tenant', 'nac-local', true)");
    try {
      const value = await run();
      await db.query("commit");
      return value;
    } catch (error) {
      await db.query("rollback");
      return error.message;
    }
  }
  try {
    await ensureDrawerStaff(admin);
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ($1, 'khobar', '35')", [`${marker}-table`]);
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ($1, 'khobar', $2, 'open')", [`${marker}-session`, `${marker}-table`]);
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')", [`${marker}-order`, `${marker}-session`]);
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ($1, 'khobar', $2, 'open')", [`${marker}-bill`, `${marker}-session`]);
    await admin.query("commit");
    for (let i = 0; i < 50; i += 1) {
      const db = client(env, "postgres", env.LOCAL_DB_PASSWORD);
      db.connectionTimeoutMillis = 8000;
      workers.push(db);
    }
    await Promise.all(workers.map((db) => db.connect()));
    closer = client(env, "postgres", env.LOCAL_DB_PASSWORD);
    await closer.connect();
    const raced = await Promise.all([
      ...workers.map((db, index) => withStaff(db, () => db.query(
        `select id from restaurant_submit_priced_item($1, 'olives', 'Olives', 1, null, null, $2, 1600, '[]'::jsonb, 1600, 1600, 'SAR', 0, null)`,
        [`${marker}-order`, `${marker}-key-${index}`],
      ).then(() => "ordered"))),
      withStaff(closer, () => closer.query("select restaurant_close_unpaid($1)", [`${marker}-session`]).then(() => "closed"), "cashier.khobar@nac.test"),
    ]);
    const ordered = raced.filter((row) => row === "ordered").length;
    const rejected = raced.filter((row) => String(row).includes("session_not_open")).length;
    const items = await admin.query("select count(*)::int as n from restaurant_order_items where order_id = $1", [`${marker}-order`]);
    const session = await admin.query("select status from restaurant_sessions where id = $1", [`${marker}-session`]);
    expect(session.rows[0].status).toBe("closed");
    expect(items.rows[0].n).toBe(ordered);
    expect(ordered + rejected).toBe(50);
    expect(raced).toContain("closed");
    const late = await withStaff(closer, () => closer.query(
      `select id from restaurant_submit_priced_item($1, 'olives', 'Olives', 1, null, null, 'late', 1600, '[]'::jsonb, 1600, 1600, 'SAR', 0, null)`,
      [`${marker}-order`],
    ));
    expect(String(late)).toMatch(/session_not_open/);
    expect((await admin.query("select count(*)::int as n from restaurant_order_items where order_id = $1", [`${marker}-order`])).rows[0].n).toBe(ordered);
  } finally {
    await Promise.all(workers.map((db) => db.end().catch(() => {})));
    if (closer) await closer.end().catch(() => {});
    await admin.query("delete from restaurant_audit_events where entity_id in (select id::text from restaurant_order_items where order_id = $1) or entity_id = $2", [`${marker}-order`, `${marker}-session`]).catch(() => {});
    await admin.query("delete from restaurant_order_items where order_id = $1", [`${marker}-order`]);
    await admin.query("delete from restaurant_bills where id = $1", [`${marker}-bill`]);
    await admin.query("delete from restaurant_orders where id = $1", [`${marker}-order`]);
    await admin.query("delete from restaurant_sessions where id = $1", [`${marker}-session`]);
    await admin.query("delete from restaurant_tables where id = $1", [`${marker}-table`]);
    await admin.end();
  }
});

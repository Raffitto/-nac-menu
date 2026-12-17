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

function client(env, user = "postgres", password = env.LOCAL_DB_PASSWORD) {
  return new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user,
    password,
    connectionTimeoutMillis: 2000,
  });
}

async function asCashier(db) {
  await db.query(
    `insert into restaurant_staff_grants (email, branch_id, role)
     values ('cashier.khobar@nac.test', 'khobar', 'cashier')
     on conflict (email, branch_id, role) do update set revoked_at = null`,
  );
  await db.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
  await db.query("select set_config('nac.branch', 'khobar', true)");
  await db.query("select set_config('nac.tenant', 'nac-local', true)");
}

test("revoked pins, grants, and anonymous incidents fail closed", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt)
       values ('synthetic-m17-session', 'khobar', 'manager', 'abc', 'def')`,
    );
    await admin.query(
      `insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at)
       values ('synthetic-m17-hash', 'synthetic-m17-session', 'khobar', 'manager', 'service', false, now() + interval '1 hour')`,
    );
    const live = await admin.query("select employee_id from restaurant_lookup_service_session('synthetic-m17-hash')");
    expect(live.rowCount).toBe(1);
    await admin.query("update restaurant_service_pins set revoked_at = now() where employee_id = 'synthetic-m17-session'");
    const revoked = await admin.query("select employee_id from restaurant_lookup_service_session('synthetic-m17-hash')");
    expect(revoked.rowCount).toBe(0);
    await admin.query("savepoint pin_clear");
    await expect(admin.query(
      "update restaurant_service_pins set revoked_at = null where employee_id = 'synthetic-m17-session'",
    )).rejects.toThrow(/pin_revoked/);
    await admin.query("rollback to savepoint pin_clear");
    await admin.query("savepoint grant_insert");
    await expect(admin.query(
      "select public.restaurant_ensure_service_grant('synthetic-m17-session', 'khobar', 'manager')",
    )).rejects.toThrow(/service_grant_forbidden/);
    await admin.query("rollback to savepoint grant_insert");
    await admin.query("savepoint incident");
    await expect(admin.query(
      "select public.restaurant_record_incident('khobar', 'forged', 'bill', 'synthetic-m17', 'forged incident', 'none')",
    )).rejects.toThrow(/sign_in_required/);
    await admin.query("rollback to savepoint incident");
    const passkeys = await admin.query("select relrowsecurity from pg_class where relname = 'restaurant_passkeys'");
    expect(passkeys.rows[0].relrowsecurity).toBe(true);
    const anon = await admin.query("select 1 from pg_roles where rolname = 'anon'");
    if (anon.rowCount) {
      const allowed = await admin.query(
        "select has_function_privilege('anon', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as ok",
      );
      expect(allowed.rows[0].ok).toBe(false);
    }
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

test("a revoked manager cannot discount the bill", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(
      `insert into restaurant_staff_grants (email, branch_id, role, revoked_at)
       values ('synthetic-m17-revoked@nac.test', 'khobar', 'manager', now())`,
    );
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-m17-revoked-table', 'khobar', 'Revoked')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-m17-revoked-session', 'khobar', 'synthetic-m17-revoked-table', 'open')");
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('synthetic-m17-revoked-order', 'synthetic-m17-revoked-session', 'khobar', 'open')");
    await admin.query(`insert into restaurant_order_items
      (order_id, branch_id, item_name, quantity, base_unit_minor, unit_minor, line_minor, currency, priced_at, status)
      values ('synthetic-m17-revoked-order', 'khobar', 'Olives', 1, 1600, 1600, 1600, 'SAR', now(), 'served')`);
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-m17-revoked-bill', 'khobar', 'synthetic-m17-revoked-session', 'open')");
    await admin.query("select set_config('request.jwt.claim.email', 'synthetic-m17-revoked@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await expect(admin.query(
      "select restaurant_record_adjustment('synthetic-m17-revoked-bill', 'discount', null, 'amount', 100, null, 'revoked discount', 'revoked-key', null)",
    )).rejects.toThrow(/grant_revoked|role_forbidden/);
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

test("eight concurrent wrong PIN attempts lock at five", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query(
      `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, failed_attempts)
       values ('synthetic-m17-pin', 'khobar', 'waiter', 'abc', 'def', 0)`,
    );
    const attempts = await Promise.all(Array.from({ length: 8 }, async () => {
      const worker = client(env);
      await worker.connect();
      try {
        return await worker.query(
          "select failed_attempts, locked from restaurant_record_pin_failure('synthetic-m17-pin', 'khobar', now())",
        );
      } finally {
        await worker.end();
      }
    }));
    const applied = attempts.filter((result) => result.rowCount === 1);
    expect(applied).toHaveLength(5);
    const row = (await admin.query(
      "select failed_attempts, locked_until from restaurant_service_pins where employee_id = 'synthetic-m17-pin'",
    )).rows[0];
    expect(row.failed_attempts).toBe(5);
    expect(row.locked_until).toBeTruthy();
  } finally {
    await admin.query("delete from restaurant_service_pins where employee_id = 'synthetic-m17-pin'");
    await admin.end();
  }
});

test("equal payments stay distinct and a retry returns the original", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await asCashier(admin);
    const open = await admin.query("select id from restaurant_shifts where branch_id = 'khobar' and status = 'open'");
    if (!open.rowCount) await admin.query("select restaurant_open_shift('khobar', 0)");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-m17-table', 'khobar', 'M17')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-m17-session', 'khobar', 'synthetic-m17-table', 'open')");
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('synthetic-m17-order', 'synthetic-m17-session', 'khobar', 'open')");
    await admin.query(`insert into restaurant_order_items
      (order_id, branch_id, item_name, quantity, base_unit_minor, unit_minor, line_minor, currency, priced_at, status)
      values ('synthetic-m17-order', 'khobar', 'Olives', 2, 1600, 1600, 3200, 'SAR', now(), 'served')`);
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-m17-bill', 'khobar', 'synthetic-m17-session', 'open')");
    await admin.query("savepoint missing_key");
    await expect(admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-m17-bill', 'card', 1600, null)",
    )).rejects.toThrow(/idempotency_key_required/);
    await admin.query("rollback to savepoint missing_key");
    const first = await admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-m17-bill', 'card', 1600, 'pay-a')",
    );
    const second = await admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-m17-bill', 'card', 1600, 'pay-b')",
    );
    const replay = await admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-m17-bill', 'card', 1600, 'pay-a')",
    );
    expect(first.rows[0].id).not.toBe(second.rows[0].id);
    expect(replay.rows[0].id).toBe(first.rows[0].id);
    await admin.query("savepoint conflict");
    await expect(admin.query(
      "select id from restaurant_record_simulated_payment('synthetic-m17-bill', 'cash', 1600, 'pay-a')",
    )).rejects.toThrow(/idempotency_conflict/);
    await admin.query("rollback to savepoint conflict");
    const count = await admin.query("select count(*)::int as n from restaurant_payments where bill_id = 'synthetic-m17-bill'");
    expect(count.rows[0].n).toBe(2);
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

test("concurrent discounts cannot exceed the bill", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-m17-cap-table', 'khobar', 'Cap')");
    await admin.query("insert into restaurant_sessions (id, branch_id, table_id, status) values ('synthetic-m17-cap-session', 'khobar', 'synthetic-m17-cap-table', 'open')");
    await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ('synthetic-m17-cap-order', 'synthetic-m17-cap-session', 'khobar', 'open')");
    await admin.query(`insert into restaurant_order_items
      (order_id, branch_id, item_name, quantity, base_unit_minor, unit_minor, line_minor, currency, priced_at, status)
      values ('synthetic-m17-cap-order', 'khobar', 'Olives', 1, 1600, 1600, 1600, 'SAR', now(), 'served')`);
    await admin.query("insert into restaurant_bills (id, branch_id, session_id, status) values ('synthetic-m17-cap-bill', 'khobar', 'synthetic-m17-cap-session', 'open')");
    await admin.query(
      `insert into restaurant_staff_grants (email, branch_id, role)
       values ('manager.khobar@nac.test', 'khobar', 'manager')
       on conflict (email, branch_id, role) do update set revoked_at = null`,
    );
    await admin.query("commit");
    async function discount(key) {
      const worker = client(env);
      await worker.connect();
      try {
        await worker.query("begin");
        await worker.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
        await worker.query("select set_config('nac.branch', 'khobar', true)");
        await worker.query("select set_config('nac.tenant', 'nac-local', true)");
        await worker.query(
          "select restaurant_record_adjustment('synthetic-m17-cap-bill', 'discount', null, 'amount', 1000, null, 'synthetic cap', $1, null)",
          [key],
        );
        await worker.query("commit");
        return "ok";
      } catch (error) {
        await worker.query("rollback");
        return error.message;
      } finally {
        await worker.end();
      }
    }
    const results = await Promise.all([discount("cap-a"), discount("cap-b")]);
    expect(results.filter((row) => row === "ok")).toHaveLength(1);
    expect(results.some((row) => row.includes("discount_exceeds_total"))).toBe(true);
    const sum = await admin.query(
      "select coalesce(sum(amount_minor), 0)::int as minor from restaurant_adjustments where bill_id = 'synthetic-m17-cap-bill' and kind = 'discount'",
    );
    expect(sum.rows[0].minor).toBe(1000);
  } finally {
    await admin.query("delete from restaurant_adjustments where bill_id = 'synthetic-m17-cap-bill'");
    await admin.query("delete from restaurant_bills where id = 'synthetic-m17-cap-bill'");
    await admin.query("delete from restaurant_order_items where order_id = 'synthetic-m17-cap-order'");
    await admin.query("delete from restaurant_orders where id = 'synthetic-m17-cap-order'");
    await admin.query("delete from restaurant_sessions where id = 'synthetic-m17-cap-session'");
    await admin.query("delete from restaurant_tables where id = 'synthetic-m17-cap-table'");
    await admin.end();
  }
});

test("a cash-out reversal adds the cash back", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(
      `insert into restaurant_staff_grants (email, branch_id, role)
       values ('cashier.khobar@nac.test', 'jeddah', 'cashier')
       on conflict do nothing`,
    );
    await admin.query("select set_config('request.jwt.claim.email', 'cashier.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'jeddah', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    const shift = (await admin.query("select id from restaurant_open_shift('jeddah', 0)")).rows[0];
    const entry = await admin.query(
      "select id from restaurant_record_drawer_entry('cash_out', 'cash', 500, 'synthetic out', null, null, null, 'synthetic-m17-out')",
    );
    await admin.query("select restaurant_reverse_drawer_entry($1, 'synthetic reversal')", [entry.rows[0].id]);
    const closed = await admin.query(
      "select expected_cash_minor from restaurant_close_shift($1, 0, 'synthetic close')",
      [shift.id],
    );
    expect(closed.rows[0].expected_cash_minor).toBe(0);
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

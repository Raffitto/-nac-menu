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

function client(env) {
  return new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
}

async function ensureReservationStaff(db) {
  await db.query(
    `insert into restaurant_staff_grants (email, branch_id, role)
     values ('manager.khobar@nac.test', 'khobar', 'manager'),
            ('waiter.khobar@nac.test', 'khobar', 'waiter')
     on conflict (email, branch_id, role) do update set revoked_at = null`,
  );
}

async function asManager(db) {
  await ensureReservationStaff(db);
  await db.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
  await db.query("select set_config('nac.branch', 'khobar', true)");
  await db.query("select set_config('nac.tenant', 'nac-local', true)");
}

test("a future booking does not block another service date", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await asManager(admin);
    const guest = (await admin.query(
      "insert into restaurant_guests (branch_id, name) values ('khobar', 'Synthetic Future') returning id",
    )).rows[0];
    await admin.query("insert into restaurant_tables (id, branch_id, label, verified_seats) values ('synthetic-m175-table', 'khobar', 'M175', 4)");
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('fixture-m175-unverified', 'khobar', 'Unverified')");
    const future = (await admin.query(
      "select id, revision from restaurant_create_reservation($1, 2, '2099-01-02', '19:00')",
      [guest.id],
    )).rows[0];
    const today = (await admin.query(
      "select id, revision from restaurant_create_reservation($1, 2, '2099-01-01', '19:00')",
      [guest.id],
    )).rows[0];
    expect(future.id).not.toBe(today.id);
    await admin.query("select restaurant_assign_table($1, 'synthetic-m175-table', $2)", [future.id, future.revision]);
    const assigned = await admin.query("select restaurant_assign_table($1, 'synthetic-m175-table', $2)", [today.id, today.revision]);
    expect(assigned.rowCount).toBe(1);
    await admin.query("savepoint too_big");
    await expect(admin.query(
      "select restaurant_create_reservation($1, 8, '2099-01-03', '19:00')",
      [guest.id],
    )).resolves.toBeTruthy();
    const large = (await admin.query(
      "select id, revision from restaurant_reservations where guest_id = $1 and service_date = '2099-01-03'",
      [guest.id],
    )).rows[0];
    await expect(admin.query(
      "select restaurant_assign_table($1, 'synthetic-m175-table', $2)",
      [large.id, large.revision],
    )).rejects.toThrow(/table_capacity/);
    await admin.query("rollback to savepoint too_big");
    await admin.query("savepoint waiter_edit");
    await admin.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    await expect(admin.query(
      "select restaurant_update_reservation($1, $2, 2, '2099-01-01', '20:00')",
      [today.id, today.revision + 1],
    )).rejects.toThrow(/role_forbidden/);
    await admin.query("rollback to savepoint waiter_edit");
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

test("concurrent reservations cannot exceed a fully verified floor", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  const date = "2099-06-01";
  try {
    await ensureReservationStaff(admin);
    await admin.query(
      `insert into restaurant_tables (id, branch_id, label, verified_seats)
       values ('fixture-m175-cover', 'khobar', 'Cover', 2)
       on conflict (id) do update set verified_seats = 2, active = true`,
    );
    await admin.query("update restaurant_tables set verified_seats = 2 where branch_id = 'khobar' and active is not false and removed_at is null");
    const guest = (await admin.query(
      "insert into restaurant_guests (branch_id, name) values ('khobar', 'Synthetic Cover') returning id",
    )).rows[0];
    const cap = (await admin.query("select restaurant_floor_cover_cap('khobar') as cap")).rows[0].cap;
    expect(Number(cap)).toBeGreaterThan(0);
    const attempts = Number(cap) / 2 + 4;
    const results = await Promise.all(Array.from({ length: attempts }, async () => {
      const worker = client(env);
      await worker.connect();
      try {
        await worker.query("begin");
        await asManager(worker);
        await worker.query("select restaurant_create_reservation($1, 2, $2::date, '19:00')", [guest.id, date]);
        await worker.query("commit");
        return "ok";
      } catch (error) {
        await worker.query("rollback");
        return error.message;
      } finally {
        await worker.end();
      }
    }));
    const booked = results.filter((row) => row === "ok").length;
    expect(booked * 2).toBeLessThanOrEqual(Number(cap));
    expect(results.some((row) => row.includes("slot_full"))).toBe(true);
    await admin.query("delete from restaurant_reservations where guest_id = $1", [guest.id]);
    await admin.query("delete from restaurant_guests where id = $1", [guest.id]);
  } finally {
    await admin.query("update restaurant_tables set verified_seats = null where branch_id = 'khobar'");
    await admin.query("delete from restaurant_tables where id = 'fixture-m175-cover'").catch(() => {});
    await admin.query("delete from restaurant_reservations where service_date = $1::date and branch_id = 'khobar'", [date]).catch(() => {});
    await admin.end();
  }
});

test("a guest allergy is visible on a new kitchen item", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = client(env);
  await admin.connect();
  try {
    await admin.query("begin");
    await asManager(admin);
    const guest = (await admin.query(
      "insert into restaurant_guests (branch_id, name, allergies) values ('khobar', 'Synthetic Allergy', 'sesame') returning id",
    )).rows[0];
    await admin.query("insert into restaurant_tables (id, branch_id, label) values ('synthetic-m175-allergy-table', 'khobar', 'Allergy')");
    const reservation = (await admin.query(
      "select id from restaurant_create_reservation($1, 2, '2099-02-02', '19:00')",
      [guest.id],
    )).rows[0];
    await admin.query(
      "insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status) values ('synthetic-m175-allergy-session', 'khobar', $1, 'synthetic-m175-allergy-table', 'open')",
      [reservation.id],
    );
    await admin.query(
      "insert into restaurant_orders (id, session_id, branch_id, status) values ('synthetic-m175-allergy-order', 'synthetic-m175-allergy-session', 'khobar', 'open')",
    );
    const item = (await admin.query(
      `insert into restaurant_order_items (order_id, branch_id, item_name, quantity, status)
       values ('synthetic-m175-allergy-order', 'khobar', 'Olives', 1, 'queued') returning allergy_alert`,
    )).rows[0];
    expect(item.allergy_alert).toBe("sesame");
    await admin.query("rollback");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

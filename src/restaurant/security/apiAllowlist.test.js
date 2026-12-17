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

test("migration order cannot leave the restaurant API role on unrelated objects", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await admin.query("create table if not exists public.synthetic_m175_secret (id integer primary key)");
    await admin.query(`
      create or replace function public.synthetic_m175_secret()
      returns integer language sql security definer set search_path to public as $fn$ select 1 $fn$
    `);
    await admin.query("revoke all on function public.synthetic_m175_secret() from public");
    await admin.query("do $r$ begin if not exists (select 1 from pg_roles where rolname = 'synthetic_management') then create role synthetic_management nologin; end if; end $r$");
    await admin.query("grant select on public.synthetic_m175_secret to synthetic_management");
    await admin.query("grant execute on function public.synthetic_m175_secret() to synthetic_management");
    await admin.query("grant select on all tables in schema public to nac_restaurant_api");
    await admin.query("grant execute on all functions in schema public to nac_restaurant_api");
    const before = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_secret', 'select') as api_table,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as api_fn
    `);
    expect(before.rows[0].api_table).toBe(true);
    expect(before.rows[0].api_fn).toBe(true);
    const sql = fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8");
    await admin.query(sql);
    const after = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_secret', 'select') as api_table,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as api_fn,
        has_table_privilege('synthetic_management', 'public.synthetic_m175_secret', 'select') as management_table,
        has_function_privilege('synthetic_management', 'public.synthetic_m175_secret()', 'execute') as management_fn,
        has_table_privilege('nac_restaurant_api', 'public.menu_staff_scope', 'select') as menu_table,
        has_function_privilege('nac_restaurant_api', 'public.nac_menu_staff_branch()', 'execute') as menu_fn,
        has_function_privilege('synthetic_management', 'public.nac_menu_staff_branch()', 'execute') as management_menu,
        has_function_privilege('nac_restaurant_api', 'public.nac_auth_email()', 'execute') as auth_email,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_sessions', 'select') as sessions,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_business_date(text)', 'execute') as business_date
    `);
    expect(after.rows[0]).toMatchObject({
      api_table: false,
      api_fn: false,
      management_table: true,
      management_fn: true,
      menu_table: false,
      menu_fn: false,
      management_menu: true,
      auth_email: true,
      sessions: true,
      business_date: true,
    });
    const anon = await admin.query("select 1 from pg_roles where rolname = 'anon'");
    if (anon.rowCount) {
      const anonExec = await admin.query("select has_function_privilege('anon', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as ok");
      expect(anonExec.rows[0].ok).toBe(false);
    }
    const authenticated = await admin.query("select 1 from pg_roles where rolname = 'authenticated'");
    if (authenticated.rowCount) {
      const authExec = await admin.query("select has_function_privilege('authenticated', 'public.restaurant_record_simulated_payment(text,text,integer,text)', 'execute') as ok");
      expect(authExec.rows[0].ok).toBe(false);
    }
    await admin.query("create table if not exists public.synthetic_m175_future (id integer primary key)");
    await admin.query("revoke all on function public.synthetic_m175_secret() from public");
    const future = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.synthetic_m175_future', 'select') as table_ok,
        has_function_privilege('nac_restaurant_api', 'public.synthetic_m175_secret()', 'execute') as fn_ok
    `);
    expect(future.rows[0].table_ok).toBe(false);
    expect(future.rows[0].fn_ok).toBe(false);
  } finally {
    await admin.query("drop table if exists public.synthetic_m175_secret");
    await admin.query("drop table if exists public.synthetic_m175_future");
    await admin.query("drop function if exists public.synthetic_m175_secret()");
    await admin.query("revoke all privileges on all functions in schema public from synthetic_management");
    await admin.query("drop role if exists synthetic_management");
    await admin.end();
  }
});

test("allowlist preserves SELECT-only and RPC grants for phase622 and phase624 when run last", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase622-khobar-bar.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase624-affogato-handoff.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8"));
    const check = await admin.query(`
      select
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'select') as prep_sel,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'insert') as prep_ins,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'update') as prep_upd,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_preparation_stages', 'delete') as prep_del,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'select') as handoff_sel,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'insert') as handoff_ins,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'update') as handoff_upd,
        has_table_privilege('nac_restaurant_api', 'public.restaurant_affogato_handoffs', 'delete') as handoff_del,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_advance_preparation(uuid,text)', 'execute') as adv_exec,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_confirm_affogato_handoff(uuid,text)', 'execute') as handoff_exec,
        has_function_privilege('public', 'public.restaurant_set_station_status(text,text,text)', 'execute') as pub_station,
        has_function_privilege('public', 'public.restaurant_set_item_status(uuid,text)', 'execute') as pub_item,
        has_function_privilege('public', 'public.restaurant_set_order_status(text,text)', 'execute') as pub_order,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_station_status(text,text,text)', 'execute') as api_station,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_item_status(uuid,text)', 'execute') as api_item,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_order_status(text,text)', 'execute') as api_order
    `);
    expect(check.rows[0]).toEqual({
      prep_sel: true,
      prep_ins: false,
      prep_upd: false,
      prep_del: false,
      handoff_sel: true,
      handoff_ins: false,
      handoff_upd: false,
      handoff_del: false,
      adv_exec: true,
      handoff_exec: true,
      pub_station: false,
      pub_item: false,
      pub_order: false,
      api_station: true,
      api_item: true,
      api_order: true,
    });
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (exists.rowCount) {
        const denied = await admin.query(
          `select
             has_function_privilege($1, 'public.restaurant_set_station_status(text,text,text)', 'execute') as s,
             has_function_privilege($1, 'public.restaurant_set_item_status(uuid,text)', 'execute') as i,
             has_function_privilege($1, 'public.restaurant_set_order_status(text,text)', 'execute') as o`,
          [roleName],
        );
        expect(denied.rows[0]).toEqual({ s: false, i: false, o: false });
      }
    }
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

test("phase625 revokes direct status updates and enforces recall RPC authorization and phase623 RLS", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    await admin.query("begin");
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase622-khobar-bar.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase623-ingredient-mapping-proposals.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase624-affogato-handoff.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase625-recall-rpc.sql"), "utf8"));
    await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8"));

    const privs = await admin.query(`
      select
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'status', 'update') as status_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'status_at', 'update') as status_at_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'collected_at', 'update') as collected_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'collected_by', 'update') as collected_by_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'delivered_at', 'update') as delivered_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'delivered_by', 'update') as delivered_by_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'course', 'update') as course_upd,
        has_column_privilege('nac_restaurant_api', 'public.restaurant_order_items', 'channel_name', 'update') as channel_upd,
        has_function_privilege('public', 'public.restaurant_recall_order_item(uuid)', 'execute') as pub_recall,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_recall_order_item(uuid)', 'execute') as api_recall,
        has_function_privilege('public', 'public.restaurant_collect_order_item(uuid)', 'execute') as pub_collect,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_collect_order_item(uuid)', 'execute') as api_collect,
        has_function_privilege('public', 'public.restaurant_deliver_order_item(uuid)', 'execute') as pub_deliver,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_deliver_order_item(uuid)', 'execute') as api_deliver,
        has_function_privilege('public', 'public.restaurant_set_order_status(text,text)', 'execute') as pub_order_status,
        has_function_privilege('nac_restaurant_api', 'public.restaurant_set_order_status(text,text)', 'execute') as api_order_status,
        has_table_privilege('nac_restaurant_api', 'public.inventory_ingredient_mapping_proposals', 'select') as prop_sel,
        has_table_privilege('nac_restaurant_api', 'public.inventory_ingredient_mapping_audit', 'select') as audit_sel
    `);
    expect(privs.rows[0]).toEqual({
      status_upd: false,
      status_at_upd: false,
      collected_upd: false,
      collected_by_upd: false,
      delivered_upd: false,
      delivered_by_upd: false,
      course_upd: true,
      channel_upd: true,
      pub_recall: false,
      api_recall: true,
      pub_collect: false,
      api_collect: true,
      pub_deliver: false,
      api_deliver: true,
      pub_order_status: false,
      api_order_status: true,
      prop_sel: false,
      audit_sel: false,
    });

    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (exists.rowCount) {
        const denied = await admin.query(
          `select
             has_function_privilege($1, 'public.restaurant_recall_order_item(uuid)', 'execute') as r,
             has_function_privilege($1, 'public.restaurant_collect_order_item(uuid)', 'execute') as c,
             has_function_privilege($1, 'public.restaurant_deliver_order_item(uuid)', 'execute') as d,
             has_function_privilege($1, 'public.restaurant_set_order_status(text,text)', 'execute') as o,
             has_function_privilege($1, 'public.restaurant_set_item_status(uuid,text)', 'execute') as i,
             has_function_privilege($1, 'public.restaurant_confirm_affogato_handoff(uuid,text)', 'execute') as h`,
          [roleName],
        );
        expect(denied.rows[0]).toEqual({ r: false, c: false, d: false, o: false, i: false, h: false });
      }
    }

    await admin.query(`
      insert into restaurant_staff_grants (email, branch_id, role, revoked_at)
      values ('manager.khobar@nac.test', 'khobar', 'manager', null),
             ('kitchen.khobar@nac.test', 'khobar', 'kitchen', null),
             ('waiter.khobar@nac.test', 'khobar', 'waiter', null),
             ('barista.khobar@nac.test', 'khobar', 'barista', null),
             ('revoked.kitchen@nac.test', 'khobar', 'kitchen', now())
      on conflict do nothing
    `);
    await admin.query(
      `insert into restaurant_tables (id, branch_id, label, active)
       values ('khobar:ws3-625', 'khobar', 'WS3-625', true)
       on conflict (id) do nothing`,
    );
    await admin.query(
      `insert into restaurant_stations (branch_id, code, name, active)
       values ('khobar', 'kitchen', 'Kitchen', true),
              ('khobar', 'bar', 'Bar', true)
       on conflict (branch_id, code) do update set active = true`,
    );
    const table = { id: "khobar:ws3-625" };
    const kitchen = (await admin.query("select id from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' and active = true")).rows[0];
    const bar = (await admin.query("select id from restaurant_stations where branch_id = 'khobar' and code = 'bar' and active = true")).rows[0];
    const guestId = "00000000-0000-4000-8000-000000000625";
    const resId = "00000000-0000-4000-8000-000000000626";
    const sessId = "session-ws3-recall-1";
    const ordId = "order-ws3-recall-1";
    const billOpenId = "bill-ws3-open-1";
    const billFinalId = "bill-ws3-final-1";

    await admin.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('nac.tenant', 'nac-local', true)");
    await admin.query("insert into restaurant_guests (id, branch_id, name) values ($1, 'khobar', 'Recall Guest') on conflict do nothing", [guestId]);
    await admin.query(
      `insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision)
       values ($1, 'khobar', $2, 2, 'seated', $3, 0)`,
      [resId, guestId, table.id],
    );
    await admin.query(
      `insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status)
       values ($1, 'khobar', $2, $3, 'open')`,
      [sessId, resId, table.id],
    );
    await admin.query(
      "insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')",
      [ordId, sessId],
    );
    await admin.query(
      "insert into restaurant_bills (id, session_id, branch_id, status, finalized_at) values ($1, $2, 'khobar', 'open', null), ($3, $2, 'khobar', 'closed_paid', now())",
      [billOpenId, sessId, billFinalId],
    );
    const kItem = (await admin.query(
      `select id from restaurant_submit_priced_item($1, 'olives-625', 'Olives', 1, null, null, 'k-625', 1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $2)`,
      [ordId, kitchen.id],
    )).rows[0];
    const bItem = (await admin.query(
      `select id from restaurant_submit_priced_item($1, 'espresso-625', 'Espresso', 1, null, null, 'b-625', 1800, '[]'::jsonb, 1800, 1800, 'SAR', null, $2)`,
      [ordId, bar.id],
    )).rows[0];
    await admin.query("update restaurant_order_items set status = 'preparing', bill_id = $2 where id = $1", [kItem.id, billOpenId]);
    await admin.query("update restaurant_order_items set status = 'ready', bill_id = $2 where id = $1", [bItem.id, billOpenId]);

    const expectApiDenied = async (sql, params) => {
      await admin.query("savepoint as_api_neg");
      await admin.query("set local role nac_restaurant_api");
      await expect(admin.query(sql, params)).rejects.toThrow(/permission denied/i);
      await admin.query("rollback to savepoint as_api_neg");
    };
    await expectApiDenied("update public.restaurant_order_items set status = 'queued' where id = $1", [kItem.id]);
    await expectApiDenied("update public.restaurant_order_items set collected_at = null, collected_by = null where id = $1", [kItem.id]);
    await expectApiDenied("update public.restaurant_order_items set delivered_at = null, delivered_by = null where id = $1", [kItem.id]);

    await admin.query("savepoint as_api_order_status");
    await admin.query("set local role nac_restaurant_api");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('request.jwt.claim.email', 'kitchen.khobar@nac.test', true)");
    await expect(
      admin.query("select public.restaurant_set_order_status($1, 'queued')", [ordId]),
    ).rejects.toThrow(/status_invalid/);
    await admin.query("rollback to savepoint as_api_order_status");

    // Monotonic collection and delivery RPCs stamp NULL -> now() and never clear back to NULL
    await admin.query("savepoint mono_collect");
    await admin.query("update restaurant_order_items set status = 'ready' where id = $1", [kItem.id]);
    await admin.query("set local role nac_restaurant_api");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('request.jwt.claim.email', 'waiter.khobar@nac.test', true)");
    expect((await admin.query("select public.restaurant_collect_order_item($1) as ok", [kItem.id])).rows[0].ok).toBe(true);
    expect((await admin.query("select public.restaurant_collect_order_item($1) as ok", [kItem.id])).rows[0].ok).toBe(false);
    expect((await admin.query("select public.restaurant_deliver_order_item($1) as ok", [kItem.id])).rows[0].ok).toBe(true);
    expect((await admin.query("select public.restaurant_deliver_order_item($1) as ok", [kItem.id])).rows[0].ok).toBe(false);
    await admin.query("reset role");
    const monoRow = (await admin.query(
      "select collected_at, collected_by, delivered_at, delivered_by from restaurant_order_items where id = $1",
      [kItem.id],
    )).rows[0];
    expect(monoRow.collected_at).toBeTruthy();
    expect(monoRow.collected_by).toBe("waiter.khobar@nac.test");
    expect(monoRow.delivered_at).toBeTruthy();
    expect(monoRow.delivered_by).toBe("waiter.khobar@nac.test");
    await admin.query("rollback to savepoint mono_collect");

    const expectRecallError = async (email, branch, itemId, pattern) => {
      await admin.query("savepoint recall_neg");
      await admin.query("set local role nac_restaurant_api");
      await admin.query("select set_config('nac.branch', $1, true)", [branch]);
      await admin.query("select set_config('request.jwt.claim.email', $1, true)", [email]);
      await expect(
        admin.query("select public.restaurant_recall_order_item($1)", [itemId]),
      ).rejects.toThrow(pattern);
      await admin.query("rollback to savepoint recall_neg");
    };

    await expectRecallError("kitchen.khobar@nac.test", "riyadh", kItem.id, /branch_forbidden/);
    await expectRecallError("waiter.khobar@nac.test", "khobar", kItem.id, /role_forbidden/);
    await expectRecallError("revoked.kitchen@nac.test", "khobar", kItem.id, /role_forbidden/);
    await expectRecallError("barista.khobar@nac.test", "khobar", kItem.id, /role_forbidden/);
    await expectRecallError("kitchen.khobar@nac.test", "khobar", bItem.id, /role_forbidden/);

    // Finalized bill rejected
    await admin.query("savepoint final_bill");
    await admin.query("update restaurant_order_items set bill_id = $2 where id = $1", [kItem.id, billFinalId]);
    await expectRecallError("kitchen.khobar@nac.test", "khobar", kItem.id, /bill_finalized/);
    await admin.query("rollback to savepoint final_bill");

    // Collected item rejected
    await admin.query("savepoint collected_item");
    await admin.query("update restaurant_order_items set collected_at = now() where id = $1", [kItem.id]);
    await expectRecallError("kitchen.khobar@nac.test", "khobar", kItem.id, /recall_not_allowed/);
    await admin.query("rollback to savepoint collected_item");

    // Delivered item rejected
    await admin.query("savepoint delivered_item");
    await admin.query("update restaurant_order_items set delivered_at = now() where id = $1", [kItem.id]);
    await expectRecallError("kitchen.khobar@nac.test", "khobar", kItem.id, /recall_not_allowed/);
    await admin.query("rollback to savepoint delivered_item");

    // Closed session rejected
    await admin.query("savepoint closed_sess");
    await admin.query("update restaurant_sessions set status = 'closed' where id = $1", [sessId]);
    await expectRecallError("kitchen.khobar@nac.test", "khobar", kItem.id, /session_not_open/);
    await admin.query("rollback to savepoint closed_sess");

    // Positive recall by kitchen actor as nac_restaurant_api preserves money and writes audit
    await admin.query("savepoint recall_ok");
    await admin.query("set local role nac_restaurant_api");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('request.jwt.claim.email', 'kitchen.khobar@nac.test', true)");
    const recalled = await admin.query("select public.restaurant_recall_order_item($1) as status", [kItem.id]);
    expect(recalled.rows[0].status).toBe("queued");
    await admin.query("release savepoint recall_ok");
    await admin.query("reset role");

    const after = (await admin.query(
      "select status, line_minor, unit_minor, base_unit_minor, tax_minor from restaurant_order_items where id = $1",
      [kItem.id],
    )).rows[0];
    expect(after).toEqual({
      status: "queued",
      line_minor: 1600,
      unit_minor: 1600,
      base_unit_minor: 1600,
      tax_minor: null,
    });
    const audit = (await admin.query(
      "select action, actor_email, detail from restaurant_audit_events where entity_id = $1 and action = 'item_recalled'",
      [String(kItem.id)],
    )).rows[0];
    expect(audit.actor_email).toBe("kitchen.khobar@nac.test");
    expect(audit.detail).toMatchObject({ previous_state: "preparing", resulting_state: "queued" });

    // phase623 RLS: owner can write/read; nac_restaurant_api and anon/authenticated cannot read
    await admin.query(
      `insert into public.inventory_ingredient_mapping_proposals (
         id, record_type, native_foodics_id, status, confidence, name, branch_id
       ) values (
         '00000000-0000-4000-8000-000000000623', 'ingredient', 'foodics-623', 'proposed', 'high', 'Olives', 'khobar'
       )`,
    );
    expect((await admin.query("select count(*)::int as rows from public.inventory_ingredient_mapping_proposals where id = '00000000-0000-4000-8000-000000000623'")).rows[0].rows).toBe(1);
    await admin.query("savepoint phase623_api");
    await admin.query("set local role nac_restaurant_api");
    await expect(
      admin.query("select * from public.inventory_ingredient_mapping_proposals"),
    ).rejects.toThrow(/permission denied/i);
    await admin.query("rollback to savepoint phase623_api");
    for (const roleName of ["anon", "authenticated"]) {
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
      if (exists.rowCount) {
        await admin.query("savepoint phase623_role");
        await admin.query(`set local role ${roleName}`);
        try {
          const rows = await admin.query("select * from public.inventory_ingredient_mapping_proposals");
          expect(rows.rowCount).toBe(0);
        } catch (err) {
          expect(String(err.message)).toMatch(/permission denied/i);
        }
        await admin.query("rollback to savepoint phase623_role");
      }
    }

    // Invalid status ('queued' cannot be recalled again)
    await expectRecallError("kitchen.khobar@nac.test", "khobar", kItem.id, /recall_not_allowed/);

    // Positive bar recall by barista
    await admin.query("savepoint recall_bar");
    await admin.query("set local role nac_restaurant_api");
    await admin.query("select set_config('nac.branch', 'khobar', true)");
    await admin.query("select set_config('request.jwt.claim.email', 'barista.khobar@nac.test', true)");
    expect((await admin.query("select public.restaurant_recall_order_item($1) as status", [bItem.id])).rows[0].status).toBe("queued");
    await admin.query("release savepoint recall_bar");
    await admin.query("reset role");
  } finally {
    await admin.query("rollback").catch(() => {});
    await admin.end();
  }
});

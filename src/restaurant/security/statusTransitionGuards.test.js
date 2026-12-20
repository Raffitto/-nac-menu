import { execFileSync } from "child_process";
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

async function setActor(db, email, branch = "khobar") {
  await db.query("select set_config('request.jwt.claim.email', $1, true)", [email]);
  await db.query("select set_config('nac.branch', $1, true)", [branch]);
  await db.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant($1), 'nac-local'), true)", [branch]);
}

async function expectSqlRejectAndUnchanged(db, savepoint, sql, params, pattern, itemId, orderId) {
  const beforeItem = (await db.query(
    "select status, status_at, collected_at, delivered_at, bill_id from restaurant_order_items where id = $1",
    [itemId],
  )).rows[0];
  const beforeAudit = (await db.query(
    "select count(*)::int as n from restaurant_audit_events where entity_id = any($1::text[])",
    [[String(itemId), String(orderId)]],
  )).rows[0].n;
  const beforeTransitions = (await db.query(
    "select count(*)::int as n from restaurant_item_transitions where item_id = $1",
    [itemId],
  )).rows[0].n;

  await db.query(`savepoint ${savepoint}`);
  await expect(db.query(sql, params)).rejects.toThrow(pattern);
  await db.query(`rollback to savepoint ${savepoint}`);

  const afterItem = (await db.query(
    "select status, status_at, collected_at, delivered_at, bill_id from restaurant_order_items where id = $1",
    [itemId],
  )).rows[0];
  const afterAudit = (await db.query(
    "select count(*)::int as n from restaurant_audit_events where entity_id = any($1::text[])",
    [[String(itemId), String(orderId)]],
  )).rows[0].n;
  const afterTransitions = (await db.query(
    "select count(*)::int as n from restaurant_item_transitions where item_id = $1",
    [itemId],
  )).rows[0].n;

  expect(afterItem).toEqual(beforeItem);
  expect(afterAudit).toBe(beforeAudit);
  expect(afterTransitions).toBe(beforeTransitions);
}

describe("phase626 status-transition security guards", () => {
  test("SQL RPCs enforce forward-only transitions, collected/delivered/finalized/closed protections, recall, handoff, and cross-branch/role isolation", async () => {
    const env = readLocalEnv();
    if (!env) return;
    const admin = new pg.Client({
      host: "127.0.0.1",
      port: Number(env.LOCAL_DB_PORT),
      database: env.LOCAL_DB_NAME,
      user: "postgres",
      password: env.LOCAL_DB_PASSWORD,
      connectionTimeoutMillis: 3000,
    });
    await admin.connect();
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    try {
      await admin.query("begin");
      await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase626-status-transition-guards.sql"), "utf8"));
      await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase627-definer-execute.sql"), "utf8"));

      await admin.query(
        `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, locked_until, revoked_at)
         values
           ($1, 'khobar', 'chef', 'h', 's', null, null),
           ($2, 'khobar', 'bar', 'h', 's', null, null),
           ($3, 'khobar', 'runner', 'h', 's', null, null),
           ($4, 'khobar', 'waiter', 'h', 's', null, null),
           ($5, 'khobar', 'manager', 'h', 's', null, null),
           ($6, 'khobar', 'chef', 'h', 's', now() + interval '1 hour', null),
           ($7, 'khobar', 'chef', 'h', 's', null, now())`,
        [
          `pin-chef-${suffix}`,
          `pin-bar-${suffix}`,
          `pin-runner-${suffix}`,
          `pin-waiter-${suffix}`,
          `pin-mgr-${suffix}`,
          `pin-locked-${suffix}`,
          `pin-revoked-${suffix}`,
        ],
      );
      await admin.query(
        `insert into restaurant_staff_grants (email, branch_id, role, revoked_at)
         values
           ($1, 'khobar', 'manager', null),
           ($2, 'khobar', 'manager', now()),
           ($3, 'riyadh', 'kitchen', null)
         on conflict do nothing`,
        [`mgr-${suffix}@nac.test`, `revoked-mgr-${suffix}@nac.test`, `riyadh-chef-${suffix}@nac.test`],
      );

      await admin.query(
        `insert into restaurant_stations (branch_id, code, name, active)
         values ('khobar', 'kitchen', 'Kitchen', true)
         on conflict (branch_id, code) do update set active = true`,
      );
      const kitchenStation = (await admin.query(
        "select id from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' and active is not false limit 1",
      )).rows[0];
      const barStation = (await admin.query(
        "select id from restaurant_stations where branch_id = 'khobar' and code = 'bar' and active is not false limit 1",
      )).rows[0];
      expect(kitchenStation?.id).toBeTruthy();
      expect(barStation?.id).toBeTruthy();

      const tOpen = `khobar:stg-open-${suffix}`;
      const tClosed = `khobar:stg-closed-${suffix}`;
      const sOpen = `sess-stg-open-${suffix}`;
      const sClosed = `sess-stg-closed-${suffix}`;
      const oOpen = `order-stg-open-${suffix}`;
      const oClosed = `order-stg-closed-${suffix}`;
      const bOpen = `bill-stg-open-${suffix}`;
      const bFinal = `bill-stg-final-${suffix}`;

      await admin.query(
        "insert into restaurant_tables (id, branch_id, label, active) values ($1, 'khobar', 'STG-1', true), ($2, 'khobar', 'STG-2', true)",
        [tOpen, tClosed],
      );
      await admin.query(
        "insert into restaurant_sessions (id, branch_id, table_id, status) values ($1, 'khobar', $3, 'open'), ($2, 'khobar', $4, 'open')",
        [sOpen, sClosed, tOpen, tClosed],
      );
      await admin.query(
        "insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $3, 'khobar', 'open'), ($2, $4, 'khobar', 'open')",
        [oOpen, oClosed, sOpen, sClosed],
      );
      await admin.query(
        `insert into restaurant_bills (id, session_id, branch_id, status, finalized_at)
         values ($1, $3, 'khobar', 'open', null), ($2, $3, 'khobar', 'closed_paid', now())`,
        [bOpen, bFinal, sOpen],
      );

      await setActor(admin, `mgr-${suffix}@nac.test`, "khobar");
      await admin.query("set local role nac_restaurant_api");

      const kitchenItem = (await admin.query(
        `select id from restaurant_submit_priced_item($1, 'olives', 'Olives', 1, null, null, $2, 1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $3)`,
        [oOpen, `k-${suffix}`, kitchenStation.id],
      )).rows[0].id;
      const barItem = (await admin.query(
        `select id from restaurant_submit_priced_item($1, 'latte', 'Latte', 1, null, null, $2, 2200, '[]'::jsonb, 2200, 2200, 'SAR', null, $3)`,
        [oOpen, `b-${suffix}`, barStation.id],
      )).rows[0].id;
      const affogatoItem = (await admin.query(
        `select id from restaurant_submit_priced_item($1, 'affogato', 'Affogato', 1, null, null, $2, 3400, '[]'::jsonb, 3400, 3400, 'SAR', null, $3)`,
        [oOpen, `a-${suffix}`, kitchenStation.id],
      )).rows[0].id;
      await admin.query(
        "select restaurant_init_preparation_stages($1, $2::jsonb)",
        [
          affogatoItem,
          JSON.stringify([
            { position: 1, station: "kitchen", task: "Ice cream" },
            { position: 2, station: "bar", task: "Espresso" },
          ]),
        ],
      );
      const closedItem = (await admin.query(
        `select id from restaurant_submit_priced_item($1, 'fries', 'Fries', 1, null, null, $2, 1800, '[]'::jsonb, 1800, 1800, 'SAR', null, $3)`,
        [oClosed, `c-${suffix}`, kitchenStation.id],
      )).rows[0].id;

      await admin.query("reset role");
      await admin.query("update restaurant_sessions set status = 'closed' where id = $1", [sClosed]);
      await admin.query("set local role nac_restaurant_api");

      // 1. Valid kitchen & bar transitions (queued -> accepted -> preparing -> ready).
      await setActor(admin, `pin-chef-${suffix}`, "khobar");
      await admin.query("select restaurant_set_item_status($1, 'accepted')", [kitchenItem]);
      await admin.query("select restaurant_set_station_status($1, 'kitchen', 'preparing')", [oOpen]);
      expect((await admin.query("select status from restaurant_order_items where id = $1", [kitchenItem])).rows[0].status).toBe("preparing");

      // Backward preparing -> accepted MUST fail with zero writes/audit.
      await expectSqlRejectAndUnchanged(admin, "sp_k_back1", "select restaurant_set_item_status($1, 'accepted')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_k_back2", "select restaurant_set_station_status($1, 'kitchen', 'accepted')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_k_back3", "select restaurant_set_order_status($1, 'accepted')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);

      // Advance kitchen item to ready, and bar item via bar station -> preparing -> ready.
      await admin.query("select restaurant_set_item_status($1, 'ready')", [kitchenItem]);
      await expectSqlRejectAndUnchanged(admin, "sp_k_same", "select restaurant_set_item_status($1, 'ready')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_k_back4", "select restaurant_set_item_status($1, 'preparing')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_k_back5", "select restaurant_set_station_status($1, 'kitchen', 'preparing')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_k_back6", "select restaurant_set_order_status($1, 'preparing')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);

      await setActor(admin, `pin-bar-${suffix}`, "khobar");
      await admin.query("select restaurant_set_station_status($1, 'bar', 'preparing')", [oOpen]);
      await admin.query("select restaurant_set_station_status($1, 'bar', 'ready')", [oOpen]);
      await expectSqlRejectAndUnchanged(admin, "sp_b_back", "select restaurant_set_station_status($1, 'bar', 'preparing')", [oOpen], /transition_not_allowed/, barItem, oOpen);

      // 2. Recall works for uncollected, undelivered, unfinalized item and allows re-preparation.
      await setActor(admin, `pin-chef-${suffix}`, "khobar");
      await admin.query("select restaurant_recall_order_item($1)", [kitchenItem]);
      expect((await admin.query("select status from restaurant_order_items where id = $1", [kitchenItem])).rows[0].status).toBe("queued");
      await admin.query("select restaurant_set_item_status($1, 'ready')", [kitchenItem]);

      // 3. Affogato runner handoff remains functional.
      await admin.query("select restaurant_advance_preparation($1, 'preparing')", [affogatoItem]);
      await admin.query("select restaurant_advance_preparation($1, 'ready')", [affogatoItem]);
      await setActor(admin, `pin-runner-${suffix}`, "khobar");
      await admin.query("select restaurant_confirm_affogato_handoff($1, 'runner')", [affogatoItem]);
      await setActor(admin, `pin-bar-${suffix}`, "khobar");
      await admin.query("select restaurant_advance_preparation($1, 'preparing')", [affogatoItem]);
      await admin.query("select restaurant_advance_preparation($1, 'ready')", [affogatoItem]);
      expect((await admin.query("select status from restaurant_order_items where id = $1", [affogatoItem])).rows[0].status).toBe("ready");
      await expectSqlRejectAndUnchanged(admin, "sp_aff_back", "select restaurant_set_item_status($1, 'preparing')", [affogatoItem], /transition_not_allowed/, affogatoItem, oOpen);

      // 4. Collected item protection: cannot return to queued/accepted/preparing/ready via ANY RPC,
      //    while legitimate runner markServed (ready -> served) works!
      await setActor(admin, `pin-runner-${suffix}`, "khobar");
      expect((await admin.query("select restaurant_collect_order_item($1) as ok", [kitchenItem])).rows[0].ok).toBe(true);

      await setActor(admin, `pin-chef-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_col_item_prep", "select restaurant_set_item_status($1, 'preparing')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_col_item_ready", "select restaurant_set_item_status($1, 'ready')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_col_st_prep", "select restaurant_set_station_status($1, 'kitchen', 'preparing')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_col_st_ready", "select restaurant_set_station_status($1, 'kitchen', 'ready')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_col_ord_prep", "select restaurant_set_order_status($1, 'preparing')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_col_recall", "select restaurant_recall_order_item($1)", [kitchenItem], /recall_not_allowed/, kitchenItem, oOpen);

      // Legitimate runner markServed: ready (collected, undelivered) -> served + deliver!
      await setActor(admin, `pin-runner-${suffix}`, "khobar");
      await admin.query("select restaurant_set_item_status($1, 'served')", [kitchenItem]);
      await admin.query("select restaurant_deliver_order_item($1)", [kitchenItem]);
      const deliveredRow = (await admin.query("select status, collected_at, delivered_at from restaurant_order_items where id = $1", [kitchenItem])).rows[0];
      expect(deliveredRow.status).toBe("served");
      expect(deliveredRow.collected_at).not.toBeNull();
      expect(deliveredRow.delivered_at).not.toBeNull();

      // 5. Delivered item protection: cannot transition to ANY prep state or served again.
      await setActor(admin, `pin-chef-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_del_item_ready", "select restaurant_set_item_status($1, 'ready')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_del_item_served", "select restaurant_set_item_status($1, 'served')", [kitchenItem], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_del_ord_ready", "select restaurant_set_order_status($1, 'ready')", [oOpen], /transition_not_allowed/, kitchenItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_del_recall", "select restaurant_recall_order_item($1)", [kitchenItem], /recall_not_allowed/, kitchenItem, oOpen);

      // 6. Finalized bill protection + mixed Round 1 finalized + Round 2 open item on same order.
      await admin.query("reset role");
      await admin.query("update restaurant_order_items set bill_id = $2 where id = any($1)", [[barItem, kitchenItem, affogatoItem], bFinal]);
      await admin.query("set local role nac_restaurant_api");

      await setActor(admin, `pin-bar-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_fin_bar_item", "select restaurant_set_item_status($1, 'served')", [barItem], /bill_finalized/, barItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_fin_bar_st", "select restaurant_set_station_status($1, 'bar', 'served')", [oOpen], /bill_finalized/, barItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_fin_bar_ord", "select restaurant_set_order_status($1, 'served')", [oOpen], /bill_finalized/, barItem, oOpen);
      await expectSqlRejectAndUnchanged(admin, "sp_fin_recall", "select restaurant_recall_order_item($1)", [barItem], /bill_finalized/, barItem, oOpen);

      // Add a fresh Round 2 kitchen item on the same order -> Round 2 advances cleanly without touching Round 1 finalized item!
      await setActor(admin, `mgr-${suffix}@nac.test`, "khobar");
      const round2Item = (await admin.query(
        `select id from restaurant_submit_priced_item($1, 'salad', 'Salad', 1, null, null, $2, 2400, '[]'::jsonb, 2400, 2400, 'SAR', null, $3)`,
        [oOpen, `r2-${suffix}`, kitchenStation.id],
      )).rows[0].id;
      await setActor(admin, `pin-chef-${suffix}`, "khobar");
      expect((await admin.query("select restaurant_set_station_status($1, 'kitchen', 'preparing') as n", [oOpen])).rows[0].n).toBe(1);
      expect((await admin.query("select status from restaurant_order_items where id = $1", [round2Item])).rows[0].status).toBe("preparing");
      expect((await admin.query("select status from restaurant_order_items where id = $1", [kitchenItem])).rows[0].status).toBe("served");

      // 7. Closed session denial, cross-branch denial, revoked/locked PIN denial, unauthorized cancel denial.
      await expectSqlRejectAndUnchanged(admin, "sp_closed_item", "select restaurant_set_item_status($1, 'preparing')", [closedItem], /session_not_open/, closedItem, oClosed);
      await expectSqlRejectAndUnchanged(admin, "sp_closed_st", "select restaurant_set_station_status($1, 'kitchen', 'preparing')", [oClosed], /session_not_open/, closedItem, oClosed);
      await expectSqlRejectAndUnchanged(admin, "sp_closed_ord", "select restaurant_set_order_status($1, 'preparing')", [oClosed], /session_not_open/, closedItem, oClosed);

      await setActor(admin, `riyadh-chef-${suffix}@nac.test`, "riyadh");
      await expectSqlRejectAndUnchanged(admin, "sp_xbranch", "select restaurant_set_item_status($1, 'ready')", [round2Item], /branch_forbidden/, round2Item, oOpen);

      await setActor(admin, `pin-locked-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_locked", "select restaurant_set_item_status($1, 'ready')", [round2Item], /role_forbidden/, round2Item, oOpen);
      await setActor(admin, `pin-revoked-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_revoked", "select restaurant_set_item_status($1, 'ready')", [round2Item], /role_forbidden/, round2Item, oOpen);

      await setActor(admin, `pin-mgr-${suffix}`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_pin_cancel", "select restaurant_set_item_status($1, 'cancelled')", [round2Item], /role_forbidden/, round2Item, oOpen);
      await setActor(admin, `revoked-mgr-${suffix}@nac.test`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_revmgr_cancel", "select restaurant_set_order_status($1, 'cancelled')", [oOpen], /role_forbidden/, round2Item, oOpen);

      // Live manager CAN cancel unfinalized Round 2 item cleanly, while finalized item cancel fails with bill_finalized.
      await setActor(admin, `mgr-${suffix}@nac.test`, "khobar");
      await expectSqlRejectAndUnchanged(admin, "sp_fin_cancel", "select restaurant_set_item_status($1, 'cancelled')", [barItem], /bill_finalized/, barItem, oOpen);
      await admin.query("select restaurant_set_item_status($1, 'cancelled')", [round2Item]);
      expect((await admin.query("select status from restaurant_order_items where id = $1", [round2Item])).rows[0].status).toBe("cancelled");

      // 8. Privilege checks on all phase626 functions.
      for (const fnSig of [
        "public.restaurant_advance_preparation(uuid,text)",
        "public.restaurant_set_item_status(uuid,text)",
        "public.restaurant_set_station_status(text,text,text)",
        "public.restaurant_set_order_status(text,text)",
      ]) {
        expect((await admin.query("select has_function_privilege('public', $1, 'execute') as ok", [fnSig])).rows[0].ok).toBe(false);
        expect((await admin.query("select has_function_privilege('nac_restaurant_api', $1, 'execute') as ok", [fnSig])).rows[0].ok).toBe(true);
        for (const roleName of ["anon", "authenticated"]) {
          const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
          if (exists.rowCount) {
            expect((await admin.query("select has_function_privilege($1, $2, 'execute') as ok", [roleName, fnSig])).rows[0].ok).toBe(false);
          }
        }
      }
    } finally {
      await admin.query("rollback").catch(() => {});
      await admin.end();
    }
  });

  test("concurrent status updates and server.mjs API guards enforce single-winner transitions and block unauthorized/replayable states", async () => {
    const env = readLocalEnv();
    if (!env) return;
    const runner = `
      import { createHash, randomBytes } from "node:crypto";
      import pg from "pg";
      import { handleWebRequest } from "./scripts/local-restaurant/server.mjs";
      import { signManagementJwt, MANAGEMENT_AUDIENCE } from "./src/restaurant/security/identityBridge.js";

      const admin = new pg.Client({
        host: "127.0.0.1",
        port: Number(process.env.LOCAL_DB_PORT),
        database: process.env.LOCAL_DB_NAME,
        user: "postgres",
        password: process.env.LOCAL_DB_PASSWORD,
      });
      await admin.connect();
      const suffix = randomBytes(4).toString("hex");
      const chefId = "syn-chef-" + suffix + "@nac.test";
      const runnerId = "syn-runner-" + suffix + "@nac.test";
      const barId = "syn-bar-" + suffix + "@nac.test";
      const mgrId = "syn-mgr-" + suffix + "@nac.test";
      const chefTok = "tok-c-" + randomBytes(12).toString("hex");
      const runnerTok = "tok-r-" + randomBytes(12).toString("hex");
      const barTok = "tok-b-" + randomBytes(12).toString("hex");
      const hash = (t) => createHash("sha256").update(t).digest("hex");

      const guestId = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1" + suffix.slice(0, 4);
      const resId = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2" + suffix.slice(0, 4);
      const tableId = "khobar:conc-" + suffix;
      const sessId = "sess-conc-" + suffix;
      const ordId = "order-conc-" + suffix;
      const billId = "bill-conc-" + suffix;

      async function call(pathname, bearer, body) {
        const res = await handleWebRequest(new Request("http://127.0.0.1:4193" + pathname, {
          method: body ? "POST" : "GET",
          headers: { "content-type": "application/json", authorization: "Bearer " + bearer },
          body: body ? JSON.stringify(body) : undefined,
        }));
        return { status: res.status, body: await res.json() };
      }

      try {
        await admin.query(
          "insert into restaurant_staff_grants (email, branch_id, role, revoked_at) values ($1,'khobar','kitchen',null),($2,'khobar','food_runner',null),($3,'khobar','barista',null),($4,'khobar','manager',null)",
          [chefId, runnerId, barId, mgrId],
        );
        await admin.query(
          "insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt) values ($1,'khobar','chef','h','s'),($2,'khobar','runner','h','s'),($3,'khobar','bar','h','s')",
          [chefId, runnerId, barId],
        );
        await admin.query(
          "insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at) values ($1,$4,'khobar','chef','service',false,now()+interval '1 hour'),($2,$5,'khobar','runner','service',false,now()+interval '1 hour'),($3,$6,'khobar','bar','service',false,now()+interval '1 hour')",
          [hash(chefTok), hash(runnerTok), hash(barTok), chefId, runnerId, barId],
        );
        await admin.query("select set_config('request.jwt.claim.email', $1, false)", [mgrId]);
        await admin.query("select set_config('nac.branch', 'khobar', false)");
        await admin.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), 'nac-local'), false)");
        await admin.query("insert into restaurant_tables (id, branch_id, label, active) values ($1, 'khobar', $2, true)", [tableId, "CONC-" + suffix]);
        await admin.query("insert into restaurant_guests (id, branch_id, name) values ($1, 'khobar', 'Conc Guest')", [guestId]);
        await admin.query("insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision) values ($1, 'khobar', $2, 2, 'seated', $3, 0)", [resId, guestId, tableId]);
        await admin.query("insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status) values ($1, 'khobar', $2, $3, 'open')", [sessId, resId, tableId]);
        await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')", [ordId, sessId]);
        await admin.query("insert into restaurant_bills (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')", [billId, sessId]);

            await admin.query("insert into restaurant_stations (branch_id, code, name, active) values ('khobar', 'kitchen', 'Kitchen', true) on conflict (branch_id, code) do update set active = true");
            const kStation = (await admin.query("select id from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' and active is not false limit 1")).rows[0];
        const item1 = (await admin.query(
          "select id from restaurant_submit_priced_item($1, 'olives', 'Olives', 1, null, null, $2, 1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $3)",
          [ordId, "i1-" + suffix, kStation.id],
        )).rows[0].id;
        const affItem = (await admin.query(
          "select id from restaurant_submit_priced_item($1, 'aff', 'Affogato', 1, null, null, $2, 3400, '[]'::jsonb, 3400, 3400, 'SAR', null, $3)",
          [ordId, "aff-" + suffix, kStation.id],
        )).rows[0].id;
        await admin.query(
          "select restaurant_init_preparation_stages($1, $2::jsonb)",
          [affItem, JSON.stringify([{ position: 1, station: "kitchen", task: "Ice" }, { position: 2, station: "bar", task: "Espresso" }])],
        );

        // Concurrent setItemStatus('ready') on item1: exactly 1 succeeds (200), 1 rejects (400 transition_not_allowed), only 1 item_status audit.
        const [c1, c2] = await Promise.all([
          call("/act", chefTok, { action: "setItemStatus", payload: [item1, "ready"] }),
          call("/act", chefTok, { action: "setItemStatus", payload: [item1, "ready"] }),
        ]);
        const item1Audits = (await admin.query("select count(*)::int as n from restaurant_audit_events where entity_id = $1 and action = 'item_status'", [item1])).rows[0].n;

        // Complete Affogato legitimately, then verify completed-stage setItemStatus('preparing') is blocked (no silent Completed 200!).
        await call("/act", chefTok, { action: "setItemStatus", payload: [affItem, "preparing"] });
        await call("/act", chefTok, { action: "setItemStatus", payload: [affItem, "ready"] });
        await call("/act", runnerTok, { action: "confirmAffogatoHandoff", payload: { itemId: affItem } });
        await call("/act", barTok, { action: "setItemStatus", payload: [affItem, "preparing"] });
        await call("/act", barTok, { action: "setItemStatus", payload: [affItem, "ready"] });

        const transitionsBefore = (await admin.query("select count(*)::int as n from restaurant_item_transitions where item_id = $1", [affItem])).rows[0].n;
        const affBackward = await call("/act", barTok, { action: "setItemStatus", payload: [affItem, "preparing"] });
        const affSame = await call("/act", barTok, { action: "setItemStatus", payload: [affItem, "ready"] });
        const transitionsAfter = (await admin.query("select count(*)::int as n from restaurant_item_transitions where item_id = $1", [affItem])).rows[0].n;

        // Concurrent collect vs kitchen backward transition on item1.
        const [colRes, backRes] = await Promise.all([
          call("/connected/intelligence", runnerTok, { action: "advanceService", itemId: item1, step: "collect" }),
          call("/act", chefTok, { action: "setItemStatus", payload: [item1, "preparing"] }),
        ]);
        const serveCollected = await call("/connected/intelligence", runnerTok, { action: "advanceService", itemId: item1, step: "deliver" });
        const markServedRemaining = await call("/act", runnerTok, { action: "markServed", payload: [ordId] });
        const markServedAllServed = await call("/act", runnerTok, { action: "markServed", payload: [ordId] });
        const item1Final = (await admin.query("select status, collected_at, delivered_at from restaurant_order_items where id = $1", [item1])).rows[0];

        // Unauthorized aal1 cancel vs aal2 cancel.
        const aal1 = signManagementJwt({ email: mgrId, secret: process.env.LOCAL_JWT_SECRET, kid: "local-1", issuer: "nac-local-auth", audience: MANAGEMENT_AUDIENCE, aal: "aal1" });
        const aal2 = signManagementJwt({ email: mgrId, secret: process.env.LOCAL_JWT_SECRET, kid: "local-1", issuer: "nac-local-auth", audience: MANAGEMENT_AUDIENCE, aal: "aal2" });
        const aal1Cancel = await call("/act", aal1, { action: "setItemStatus", payload: [affItem, "cancelled"] });
        const aal2Cancel = await call("/act", aal2, { action: "setItemStatus", payload: [affItem, "cancelled"] });

        process.stdout.write(JSON.stringify({
          concurrentStatuses: [c1.status, c2.status].sort((a, b) => a - b),
          concurrentReasons: [c1.body.reason || "ok", c2.body.reason || "ok"].sort(),
          item1Audits,
          affBackward,
          affSame,
          transitionsUnchanged: transitionsBefore === transitionsAfter,
          colRes,
          backRes,
          serveCollected,
          markServedRemainingStatus: markServedRemaining.status,
          markServedAllServed,
          item1FinalStatus: item1Final.status,
          item1Delivered: Boolean(item1Final.delivered_at),
          aal1Cancel,
          aal2Cancel,
        }));
      } finally {
        await admin.query("delete from restaurant_item_transitions where session_id = $1", [sessId]).catch(() => {});
        await admin.query("delete from restaurant_affogato_handoffs where order_item_id in (select id from restaurant_order_items where order_id = $1)", [ordId]).catch(() => {});
        await admin.query("delete from restaurant_preparation_stages where order_item_id in (select id from restaurant_order_items where order_id = $1)", [ordId]).catch(() => {});
        await admin.query("delete from restaurant_order_items where order_id = $1", [ordId]).catch(() => {});
        await admin.query("delete from restaurant_bills where id = $1", [billId]).catch(() => {});
        await admin.query("delete from restaurant_orders where id = $1", [ordId]).catch(() => {});
        await admin.query("delete from restaurant_sessions where id = $1", [sessId]).catch(() => {});
        await admin.query("delete from restaurant_reservations where id = $1", [resId]).catch(() => {});
        await admin.query("delete from restaurant_guests where id = $1", [guestId]).catch(() => {});
        await admin.query("delete from restaurant_tables where id = $1", [tableId]).catch(() => {});
        await admin.query("delete from restaurant_service_sessions where token_hash in ($1,$2,$3)", [hash(chefTok), hash(runnerTok), hash(barTok)]).catch(() => {});
        await admin.query("delete from restaurant_service_pins where employee_id in ($1,$2,$3)", [chefId, runnerId, barId]).catch(() => {});
        await admin.query("delete from restaurant_staff_grants where email in ($1,$2,$3,$4)", [chefId, runnerId, barId, mgrId]).catch(() => {});
        await admin.end();
      }
      process.exit(0);
    `;
    const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", runner], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ...env,
        NODE_ENV: "development",
        LOCAL_RESTAURANT_DEMO: "1",
        LOCAL_JWT_SECRET: env.LOCAL_JWT_SECRET || "synthetic-local-jwt-secret",
      },
      encoding: "utf8",
    });
    const out = JSON.parse(stdout);
    expect(out.concurrentStatuses).toEqual([200, 400]);
    expect(out.concurrentReasons).toEqual(["ok", "transition_not_allowed"]);
    expect(out.item1Audits).toBe(1);
    expect(out.affBackward).toEqual({ status: 400, body: { ok: false, reason: "transition_not_allowed" } });
    expect(out.affSame).toEqual({ status: 400, body: { ok: false, reason: "transition_not_allowed" } });
    expect(out.transitionsUnchanged).toBe(true);
    expect(out.colRes.status).toBe(200);
    expect(out.colRes.body.ok).toBe(true);
    expect(out.backRes).toEqual({ status: 400, body: { ok: false, reason: "transition_not_allowed" } });
    expect(out.serveCollected.status).toBe(200);
    expect(out.serveCollected.body.ok).toBe(true);
    expect(out.item1FinalStatus).toBe("served");
    expect(out.item1Delivered).toBe(true);
    expect(out.markServedRemainingStatus).toBe(200);
    expect(out.markServedAllServed).toEqual({ status: 400, body: { ok: false, reason: "transition_not_allowed" } });
    expect(out.aal1Cancel).toEqual({ status: 400, body: { ok: false, reason: "mfa_required" } });
    expect(out.aal2Cancel.status).toBe(200);
    expect(out.aal2Cancel.body).toMatchObject({ ok: true, consumption: { post: false, reason: "stage_recipe_not_split" } });
  });
});

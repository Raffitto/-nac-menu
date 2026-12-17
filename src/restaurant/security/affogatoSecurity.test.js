import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import pg from "pg";
import { render, screen } from "@testing-library/react";
import RunnerWorkspace from "../workspace/RunnerWorkspace";
import KitchenWorkspace from "../service/KitchenWorkspace";
import { serviceActionAllowed } from "./servicePermissions";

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
  await db.query("select set_config('nac.tenant', 'nac-local', true)");
}

async function expectSqlReject(db, savepoint, sql, params, pattern) {
  await db.query(`savepoint ${savepoint}`);
  await expect(db.query(sql, params)).rejects.toThrow(pattern);
  await db.query(`rollback to savepoint ${savepoint}`);
}

describe("Affogato security, auth boundary, and handoff enforcement", () => {
  test("SQL phase622 + phase624 enforce PIN auth, role/station isolation, cross-branch isolation, direct table boundaries, handoff gate, idempotency, and audit sync", async () => {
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
    try {
      await admin.query("begin");
      await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase622-khobar-bar.sql"), "utf8"));
      await admin.query(fs.readFileSync(path.resolve("scripts/local-restaurant/phase624-affogato-handoff.sql"), "utf8"));

      // Seed active 6-digit service PIN actors (without management restaurant_staff_grants rows),
      // plus a locked PIN, a revoked PIN, a revoked manager grant, and a Riyadh staff grant.
      await admin.query(
        `insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, locked_until, revoked_at)
         values
           ('pin-chef-khobar', 'khobar', 'chef', 'h', 's', null, null),
           ('pin-runner-khobar', 'khobar', 'runner', 'h', 's', null, null),
           ('pin-barista-khobar', 'khobar', 'bar', 'h', 's', null, null),
           ('pin-waiter-khobar', 'khobar', 'waiter', 'h', 's', null, null),
           ('pin-manager-khobar', 'khobar', 'manager', 'h', 's', null, null),
           ('pin-locked-khobar', 'khobar', 'runner', 'h', 's', now() + interval '1 hour', null),
           ('pin-revoked-khobar', 'khobar', 'runner', 'h', 's', null, now())`,
      );
      await admin.query(
        `insert into restaurant_staff_grants (email, branch_id, role, revoked_at)
         values
           ('revoked.mgr@nac.test', 'khobar', 'manager', now()),
           ('riyadh.runner@nac.test', 'riyadh', 'food_runner', null),
           ('khobar.mgr@nac.test', 'khobar', 'manager', null)
         on conflict do nothing`,
      );

      // Create two synthetic Khobar tables, sessions, orders, and items inside rolled-back tx.
      const tableId = `table-aff-sec-${Date.now()}`;
      const tableId2 = `table-aff-sec2-${Date.now()}`;
      await admin.query(
        `insert into restaurant_tables (id, branch_id, label, active)
         values ($1, 'khobar', 'AffSec-T1', true), ($2, 'khobar', 'AffSec-T2', true)`,
        [tableId, tableId2],
      );
      const openSessionId = `sess-aff-sec-${Date.now()}`;
      const closedSessionId = `sess-aff-closed-${Date.now()}`;
      const orderId = `order-aff-sec-${Date.now()}`;
      const closedOrderId = `order-aff-closed-${Date.now()}`;

      await admin.query(
        `insert into restaurant_sessions (id, branch_id, table_id, status)
         values ($1, 'khobar', $3, 'open'), ($2, 'khobar', $4, 'open')`,
        [openSessionId, closedSessionId, tableId, tableId2],
      );
      await admin.query(
        `insert into restaurant_orders (id, session_id, branch_id, status)
         values ($1, $3, 'khobar', 'open'), ($2, $4, 'khobar', 'open')`,
        [orderId, closedOrderId, openSessionId, closedSessionId],
      );

      await admin.query(
        `insert into restaurant_stations (branch_id, code, name, active)
         values ('khobar', 'kitchen', 'Kitchen', true)
         on conflict (branch_id, code) do update set active = true`,
      );
      const kitchenStation = (await admin.query(
        "select id, code, name from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' limit 1",
      )).rows[0];
      const barStation = (await admin.query(
        "select id, code, name from restaurant_stations where branch_id = 'khobar' and code = 'bar' limit 1",
      )).rows[0];

      const affogatoId = "11111111-1111-4111-8111-111111111101";
      const closedAffId = "11111111-1111-4111-8111-111111111102";
      const olivesId = "11111111-1111-4111-8111-111111111103";
      const latteId = "11111111-1111-4111-8111-111111111104";

      await admin.query(
        `insert into restaurant_order_items
           (id, order_id, branch_id, catalogue_item_id, item_name, quantity, status, station_id, station_code, station_name, base_unit_minor, unit_minor, line_minor, currency, priced_at, client_key)
         values
           ($1, $5, 'khobar', 'f70639bb-93bf-4097-aec5-6dbf60c136d4', 'Affogato', 1, 'queued', $7, 'kitchen', $8, 3900, 3900, 3900, 'SAR', now(), 'ck-aff'),
           ($2, $6, 'khobar', 'f70639bb-93bf-4097-aec5-6dbf60c136d4', 'Affogato', 1, 'queued', $7, 'kitchen', $8, 3900, 3900, 3900, 'SAR', now(), 'ck-closed'),
           ($3, $5, 'khobar', 'cat-olives', 'Olives', 1, 'queued', $7, 'kitchen', $8, 1600, 1600, 1600, 'SAR', now(), 'ck-olives'),
           ($4, $5, 'khobar', 'cat-latte', 'Latte', 1, 'queued', $9, 'bar', $10, 2200, 2200, 2200, 'SAR', now(), 'ck-latte')`,
        [affogatoId, closedAffId, olivesId, latteId, orderId, closedOrderId, kitchenStation.id, kitchenStation.name, barStation.id, barStation.name],
      );
      const affOnlyOrderId = `order-aff-only-${Date.now()}`;
      const affOnlyId = "11111111-1111-4111-8111-111111111105";
      await admin.query(
        `insert into restaurant_orders (id, session_id, branch_id, status)
         values ($1, $2, 'khobar', 'open')`,
        [affOnlyOrderId, openSessionId],
      );
      await admin.query(
        `insert into restaurant_order_items
           (id, order_id, branch_id, catalogue_item_id, item_name, quantity, status, station_id, station_code, station_name, base_unit_minor, unit_minor, line_minor, currency, priced_at, client_key)
         values
           ($1, $2, 'khobar', 'f70639bb-93bf-4097-aec5-6dbf60c136d4', 'Affogato', 1, 'queued', $3, 'kitchen', $4, 3900, 3900, 3900, 'SAR', now(), 'ck-aff-only')`,
        [affOnlyId, affOnlyOrderId, kitchenStation.id, kitchenStation.name],
      );

      // Run all authorization checks as unprivileged nac_restaurant_api role!
      await admin.query("set local role nac_restaurant_api");

      // 1. Direct table mutations on stages and handoffs MUST be denied to nac_restaurant_api.
      await setActor(admin, "pin-runner-khobar", "khobar");
      await expectSqlReject(
        admin,
        "direct_handoff_insert",
        "insert into restaurant_affogato_handoffs (order_item_id, branch_id, confirmed, confirmed_by_role) values ($1, 'khobar', true, 'runner')",
        [affogatoId],
        /permission denied/,
      );
      await expectSqlReject(
        admin,
        "direct_stage_insert",
        "insert into restaurant_preparation_stages (branch_id, order_item_id, position, station_code, task) values ('khobar', $1, 1, 'kitchen', 'Ice cream')",
        [affogatoId],
        /permission denied/,
      );

      // 2. Service PIN waiter initializes Affogato stages via SECURITY DEFINER function.
      // Non-managers CANNOT supply custom/bar-only stage shapes or non-Affogato items (MEDIUM-3).
      await setActor(admin, "pin-waiter-khobar", "khobar");
      await expectSqlReject(
        admin,
        "bar_only_stage_bypass",
        "select restaurant_init_preparation_stages($1, $2::jsonb)",
        [affogatoId, JSON.stringify([{ position: 1, station: "bar", task: "Coffee" }])],
        /role_forbidden/,
      );
      await expectSqlReject(
        admin,
        "non_affogato_stage_init",
        "select restaurant_init_preparation_stages($1, $2::jsonb)",
        [olivesId, JSON.stringify([{ position: 1, station: "kitchen", task: "Ice cream and cookie pieces" }, { position: 2, station: "bar", task: "Coffee" }])],
        /role_forbidden/,
      );
      await setActor(admin, "pin-manager-khobar", "khobar");
      await expectSqlReject(
        admin,
        "pin_manager_custom_stages",
        "select restaurant_init_preparation_stages($1, $2::jsonb)",
        [affogatoId, JSON.stringify([{ position: 1, station: "bar", task: "Coffee" }])],
        /role_forbidden/,
      );

      await setActor(admin, "pin-waiter-khobar", "khobar");
      const stages = [
        { position: 1, station: "kitchen", task: "Ice cream and cookie pieces" },
        { position: 2, station: "bar", task: "Coffee" },
      ];
      const initCount = (await admin.query(
        "select restaurant_init_preparation_stages($1, $2::jsonb) as n",
        [affogatoId, JSON.stringify(stages)],
      )).rows[0].n;
      expect(initCount).toBe(2);
      await admin.query("select restaurant_init_preparation_stages($1, $2::jsonb)", [closedAffId, JSON.stringify(stages)]);
      await admin.query("select restaurant_init_preparation_stages($1, $2::jsonb)", [affOnlyId, JSON.stringify(stages)]);
      await admin.query("reset role");
      await admin.query("update restaurant_sessions set status = 'closed' where id = $1", [closedSessionId]);
      await admin.query("set local role nac_restaurant_api");

      // 3. Generic station/order bypass attempts MUST fail while Affogato stages are open.
      await setActor(admin, "pin-chef-khobar", "khobar");
      await expectSqlReject(
        admin,
        "bypass_item_status",
        "select restaurant_set_item_status($1, 'ready')",
        [affogatoId],
        /preparation_incomplete/,
      );
      await expectSqlReject(
        admin,
        "bypass_station_preparing",
        "select restaurant_set_station_status($1, 'kitchen', 'preparing')",
        [affOnlyOrderId],
        /preparation_incomplete/,
      );
      await expectSqlReject(
        admin,
        "bypass_order_ready",
        "select restaurant_set_order_status($1, 'ready')",
        [affOnlyOrderId],
        /preparation_incomplete/,
      );
      // Mixed order: Olives updates, while Affogato stays untouched at 'queued'!
      const stationUpdated = (await admin.query("select restaurant_set_station_status($1, 'kitchen', 'preparing') as n", [orderId])).rows[0].n;
      expect(stationUpdated).toBe(1);
      await admin.query("select restaurant_set_order_status($1, 'preparing')", [orderId]);
      const affAfterOrderStatus = (await admin.query(
        "select status from restaurant_order_items where id = $1",
        [affogatoId],
      )).rows[0].status;
      expect(affAfterOrderStatus).toBe("queued");
      // Barista CANNOT touch Kitchen Olives item or kitchen station!
      await setActor(admin, "pin-barista-khobar", "khobar");
      await expectSqlReject(
        admin,
        "barista_kitchen_item",
        "select restaurant_set_item_status($1, 'ready')",
        [olivesId],
        /role_forbidden/,
      );
      await expectSqlReject(
        admin,
        "barista_kitchen_station",
        "select restaurant_set_station_status($1, 'kitchen', 'ready')",
        [orderId],
        /role_forbidden/,
      );
      // Kitchen chef CANNOT touch Bar Latte item or bar station!
      await setActor(admin, "pin-chef-khobar", "khobar");
      await expectSqlReject(
        admin,
        "chef_bar_item",
        "select restaurant_set_item_status($1, 'ready')",
        [latteId],
        /role_forbidden/,
      );
      await expectSqlReject(
        admin,
        "chef_bar_station",
        "select restaurant_set_station_status($1, 'bar', 'ready')",
        [orderId],
        /role_forbidden/,
      );

      // 4. Handoff MUST be blocked until Kitchen stage is complete.
      await setActor(admin, "pin-runner-khobar", "khobar");
      await expectSqlReject(
        admin,
        "handoff_before_kitchen",
        "select restaurant_confirm_affogato_handoff($1, 'runner')",
        [affogatoId],
        /kitchen_incomplete/,
      );

      // 5. Kitchen chef PIN advances Kitchen stage -> preparing -> ready.
      await setActor(admin, "pin-chef-khobar", "khobar");
      const prepAuditBefore = (await admin.query(
        "select count(*)::int as n from restaurant_audit_events where branch_id = 'khobar' and entity_id = $1::text",
        [affogatoId],
      )).rows[0].n;
      expect((await admin.query("select restaurant_advance_preparation($1, 'preparing') as l", [affogatoId])).rows[0].l).toBe("Kitchen preparing");
      expect((await admin.query("select restaurant_advance_preparation($1, 'ready') as l", [affogatoId])).rows[0].l).toBe("Ready for Bar");
      const prepAuditAfter = (await admin.query(
        "select count(*)::int as n from restaurant_audit_events where branch_id = 'khobar' and entity_id = $1::text",
        [affogatoId],
      )).rows[0].n;
      expect(prepAuditAfter).toBe(prepAuditBefore + 2);

      // 6. Barista PIN is STILL blocked before runner handoff; Chef cannot advance Bar stage.
      await setActor(admin, "pin-barista-khobar", "khobar");
      await expectSqlReject(
        admin,
        "bar_before_handoff",
        "select restaurant_advance_preparation($1, 'preparing')",
        [affogatoId],
        /runner_handoff_required/,
      );

      // 7. Spoofing p_role='runner' from waiter, chef, barista, locked PIN, revoked PIN, revoked manager grant, or Riyadh branch MUST fail.
      for (const [sp, email, branch, errRe] of [
        ["spoof_waiter", "pin-waiter-khobar", "khobar", /runner_required/],
        ["spoof_chef", "pin-chef-khobar", "khobar", /runner_required/],
        ["spoof_barista", "pin-barista-khobar", "khobar", /runner_required/],
        ["locked_pin", "pin-locked-khobar", "khobar", /role_forbidden/],
        ["revoked_pin", "pin-revoked-khobar", "khobar", /role_forbidden/],
        ["revoked_mgr", "revoked.mgr@nac.test", "khobar", /role_forbidden/],
        ["cross_branch", "riyadh.runner@nac.test", "riyadh", /branch_forbidden/],
      ]) {
        await setActor(admin, email, branch);
        await expectSqlReject(
          admin,
          sp,
          "select restaurant_confirm_affogato_handoff($1, 'runner')",
          [affogatoId],
          errRe,
        );
      }

      // 8. Closed session rejects stage advance.
      await setActor(admin, "pin-chef-khobar", "khobar");
      await expectSqlReject(
        admin,
        "closed_session_advance",
        "select restaurant_advance_preparation($1, 'preparing')",
        [closedAffId],
        /session_not_open/,
      );

      // 9. Runner PIN confirms handoff -> DB records authoritative actor 'food_runner' and writes 1 audit event.
      await setActor(admin, "pin-runner-khobar", "khobar");
      const firstHandoff = (await admin.query(
        "select restaurant_confirm_affogato_handoff($1, 'runner') as h",
        [affogatoId],
      )).rows[0].h;
      expect(firstHandoff.ok).toBe(true);
      expect(firstHandoff.idempotent).toBe(false);
      expect(firstHandoff.confirmedByRole).toBe("food_runner");

      const auditAfterHandoff = (await admin.query(
        "select count(*)::int as n from restaurant_audit_events where branch_id = 'khobar' and entity_id = $1::text",
        [affogatoId],
      )).rows[0].n;
      expect(auditAfterHandoff).toBe(prepAuditAfter + 1);

      // Idempotent repeat does NOT overwrite original confirmer or emit duplicate audit event.
      await setActor(admin, "khobar.mgr@nac.test", "khobar");
      const repeatHandoff = (await admin.query(
        "select restaurant_confirm_affogato_handoff($1, 'manager') as h",
        [affogatoId],
      )).rows[0].h;
      expect(repeatHandoff.idempotent).toBe(true);
      expect(repeatHandoff.confirmedByRole).toBe("food_runner");
      expect(repeatHandoff.confirmedAt).toBe(firstHandoff.confirmedAt);
      const auditAfterRepeat = (await admin.query(
        "select count(*)::int as n from restaurant_audit_events where branch_id = 'khobar' and entity_id = $1::text",
        [affogatoId],
      )).rows[0].n;
      expect(auditAfterRepeat).toBe(auditAfterHandoff);

      // 10. Barista PIN can now advance Bar stage -> preparing -> ready.
      await setActor(admin, "pin-chef-khobar", "khobar");
      await expectSqlReject(
        admin,
        "chef_cannot_bar",
        "select restaurant_advance_preparation($1, 'preparing')",
        [affogatoId],
        /role_forbidden/,
      );
      await setActor(admin, "pin-barista-khobar", "khobar");
      expect((await admin.query("select restaurant_advance_preparation($1, 'preparing') as l", [affogatoId])).rows[0].l).toBe("Bar preparing");
      expect((await admin.query("select restaurant_advance_preparation($1, 'ready') as l", [affogatoId])).rows[0].l).toBe("Completed");

      // 11. Cancellation boundary: pure service PINs (even manager PIN) and revoked grants CANNOT cancel preparation; live manager grant CAN.
      await setActor(admin, "pin-manager-khobar", "khobar");
      await expectSqlReject(
        admin,
        "pin_cannot_cancel_prep",
        "select restaurant_cancel_preparation($1)",
        [affogatoId],
        /role_forbidden/,
      );
      await expectSqlReject(
        admin,
        "pin_cannot_cancel_item",
        "select restaurant_set_item_status($1, 'cancelled')",
        [affogatoId],
        /role_forbidden/,
      );
      await setActor(admin, "revoked.mgr@nac.test", "khobar");
      await expectSqlReject(
        admin,
        "revoked_mgr_cancel",
        "select restaurant_cancel_preparation($1)",
        [affogatoId],
        /role_forbidden/,
      );
      await setActor(admin, "khobar.mgr@nac.test", "khobar");
      await admin.query("select restaurant_set_item_status($1, 'cancelled')", [affogatoId]);
      const handoffAfterCancel = (await admin.query(
        "select count(*)::int as n from restaurant_affogato_handoffs where order_item_id = $1",
        [affogatoId],
      )).rows[0].n;
      expect(handoffAfterCancel).toBe(0);

      // 12. HIGH-1: PUBLIC / anon / authenticated MUST NOT have execute privilege on status mutators.
      for (const roleName of ["public", "anon", "authenticated"]) {
        if (roleName !== "public") {
          const exists = await admin.query("select 1 from pg_roles where rolname = $1", [roleName]);
          if (!exists.rowCount) continue;
        }
        const privs = await admin.query(
          `select
             has_function_privilege($1, 'public.restaurant_set_station_status(text,text,text)', 'execute') as station_exec,
             has_function_privilege($1, 'public.restaurant_set_item_status(uuid,text)', 'execute') as item_exec,
             has_function_privilege($1, 'public.restaurant_set_order_status(text,text)', 'execute') as order_exec`,
          [roleName],
        );
        expect(privs.rows[0]).toEqual({ station_exec: false, item_exec: false, order_exec: false });
      }

      await admin.query("reset role");
      await admin.query("rollback");
    } finally {
      await admin.query("rollback").catch(() => {});
      await admin.end();
    }
  });

  test("RunnerWorkspace hides cancelled/closed Affogato handoffs and KitchenWorkspace locks controls while waiting for handoff", () => {
    expect(serviceActionAllowed("runner", "setOwnerControls")).toBe(false);
    expect(serviceActionAllowed("barista", "confirmAffogatoHandoff")).toBe(false);
    expect(serviceActionAllowed("kitchen", "confirmAffogatoHandoff")).toBe(false);

    const state = {
      sessions: [
        { id: "s-open", status: "open", tableId: "t-1", guestId: "g-1" },
        { id: "s-closed", status: "closed", tableId: "t-2", guestId: "g-1" },
      ],
      tables: [
        { id: "t-1", label: "Table 1" },
        { id: "t-2", label: "Table 2" },
      ],
      guests: [{ id: "g-1", name: "Nora" }],
      stations: [{ id: "st-k", code: "kitchen", name: "Kitchen", active: true }],
      tickets: [
        { id: "tk-1", orderId: "o-open", sessionId: "s-open", station: "kitchen", stationName: "Kitchen", status: "queued" },
      ],
      orders: [
        {
          id: "o-open",
          sessionId: "s-open",
          items: [
            {
              id: "item-active",
              name: "Affogato",
              quantity: 1,
              status: "queued",
              station: "bar",
              preparation: { label: "Waiting for runner handoff", needsHandoff: true },
            },
            {
              id: "item-cancelled",
              name: "Affogato",
              quantity: 1,
              status: "cancelled",
              station: "bar",
              preparation: { label: "Waiting for runner handoff", needsHandoff: true },
            },
          ],
        },
        {
          id: "o-closed",
          sessionId: "s-closed",
          items: [
            {
              id: "item-closed",
              name: "Affogato",
              quantity: 1,
              status: "queued",
              station: "bar",
              preparation: { label: "Waiting for runner handoff", needsHandoff: true },
            },
          ],
        },
      ],
    };

    render(<RunnerWorkspace restaurant={{ state }} role="runner" dispatch={jest.fn()} />);
    expect(screen.getByText(/item-act/)).toBeInTheDocument();
    expect(screen.queryByText(/item-can/)).not.toBeInTheDocument();
    expect(screen.queryByText(/item-clo/)).not.toBeInTheDocument();

    render(<KitchenWorkspace restaurant={{ state: { ...state, tickets: [{ id: "tk-bar", orderId: "o-open", sessionId: "s-open", station: "bar", stationName: "Bar", status: "queued" }], stations: [{ id: "st-b", code: "bar", name: "Bar", active: true }] } }} role="barista" dispatch={jest.fn()} initialStation="bar" />);
    expect(screen.getByRole("button", { name: /^Start preparing/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Mark ready/ })).toBeDisabled();
    screen.getByText("Item controls").click();
    expect(screen.getByRole("button", { name: /^Prepare, Affogato/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Ready, Affogato/ })).toBeDisabled();
  });

  test("server rejects manager-role service PIN on privileged writes/cancellations and rejects demoted or locked PIN sessions", () => {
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
      const empId = "synthetic-pin-mgr-" + suffix + "@nac.test";
      const token = "pin-tok-" + randomBytes(16).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const results = {};

      async function call(pathname, bearer, body) {
        const res = await handleWebRequest(new Request("http://127.0.0.1:4193" + pathname, {
          method: body ? "POST" : "GET",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + bearer,
          },
          body: body ? JSON.stringify(body) : undefined,
        }));
        return { status: res.status, body: await res.json() };
      }

      try {
        await admin.query(
          "insert into restaurant_staff_grants (email, branch_id, role, revoked_at) values ($1, 'khobar', 'manager', null)",
          [empId],
        );
        await admin.query(
          "insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, locked_until, revoked_at) values ($1, 'khobar', 'manager', 'h', 's', null, null)",
          [empId],
        );
        await admin.query(
          "insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at) values ($1, $2, 'khobar', 'manager', 'service', false, now() + interval '1 hour')",
          [tokenHash, empId],
        );

        // Even with a live manager grant, a service PIN session MUST be rejected on privileged actions.
        results.pinCancelOrder = await call("/act", token, { action: "cancelOrder", payload: { billId: "nonexistent", reason: "test" } });
        results.pinDiscountBill = await call("/act", token, { action: "discountBill", payload: { billId: "nonexistent", basis: "amount", value: 1, reason: "test", idempotencyKey: "k1" } });
        results.pinCancelItem = await call("/act", token, { action: "setItemStatus", payload: ["11111111-1111-4111-8111-111111111199", "cancelled"] });
        results.pinCancelKitchen = await call("/act", token, { action: "setKitchenStatus", payload: ["nonexistent-order", "cancelled"] });

        // aal1 management token (no MFA) MUST be rejected with mfa_required.
        const aal1 = signManagementJwt({
          email: empId,
          secret: process.env.LOCAL_JWT_SECRET,
          kid: "local-1",
          issuer: "nac-local-auth",
          audience: MANAGEMENT_AUDIENCE,
          aal: "aal1",
        });
        results.aal1DiscountBill = await call("/act", aal1, { action: "discountBill", payload: { billId: "nonexistent", basis: "amount", value: 1, reason: "test", idempotencyKey: "k2" } });
        results.aal1CancelItem = await call("/act", aal1, { action: "setItemStatus", payload: ["11111111-1111-4111-8111-111111111199", "cancelled"] });
        results.aal1CancelKitchen = await call("/act", aal1, { action: "setKitchenStatus", payload: ["nonexistent-order", "cancelled"] });

        // aal2 management token passes session, MFA, and live grant checks (reaches business lookup instead of auth rejection).
        const aal2 = signManagementJwt({
          email: empId,
          secret: process.env.LOCAL_JWT_SECRET,
          kid: "local-1",
          issuer: "nac-local-auth",
          audience: MANAGEMENT_AUDIENCE,
          aal: "aal2",
        });
        results.aal2CancelItem = await call("/act", aal2, { action: "setItemStatus", payload: ["11111111-1111-4111-8111-111111111199", "cancelled"] });
        results.aal2CancelKitchen = await call("/act", aal2, { action: "setKitchenStatus", payload: ["nonexistent-order", "cancelled"] });

        // Expired lockout does NOT block active PIN session.
        await admin.query(
          "update restaurant_service_pins set locked_until = now() - interval '1 minute' where employee_id = $1 and branch_id = 'khobar'",
          [empId],
        );
        results.expiredLockFlags = await call("/connected/intelligence", token, { action: "flags" });

        // Active lockout immediately rejects existing PIN session.
        await admin.query(
          "update restaurant_service_pins set locked_until = now() + interval '15 minutes' where employee_id = $1 and branch_id = 'khobar'",
          [empId],
        );
        results.lockedState = await call("/state", token);
        results.lockedAct = await call("/act", token, { action: "seatParty", payload: {} });

        // Demoted PIN role immediately rejects existing PIN session.
        await admin.query(
          "update restaurant_service_pins set locked_until = null, role = 'waiter' where employee_id = $1 and branch_id = 'khobar'",
          [empId],
        );
        results.demotedState = await call("/state", token);
        results.demotedAct = await call("/act", token, { action: "seatParty", payload: {} });

        // Kitchen PIN calling setKitchenStatus with 'queued' MUST fail with status_invalid and preserve collected/delivered/finalized items.
        const kSuffix = randomBytes(4).toString("hex");
        const kEmpId = "synthetic-pin-kit-" + kSuffix + "@nac.test";
        const kToken = "pin-kit-tok-" + randomBytes(16).toString("hex");
        const kTokenHash = createHash("sha256").update(kToken).digest("hex");
        const kGuestId = "91919191-9191-4191-8191-91919191" + kSuffix.slice(0, 4);
        const kResId = "92929292-9292-4292-8292-92929292" + kSuffix.slice(0, 4);
        const kSessId = "session-pin-q-" + kSuffix;
        const kOrdId = "order-pin-q-" + kSuffix;
        const kBillId = "bill-pin-q-" + kSuffix;
        try {
          await admin.query(
            "insert into restaurant_staff_grants (email, branch_id, role, revoked_at) values ($1, 'khobar', 'kitchen', null)",
            [kEmpId],
          );
          await admin.query(
            "insert into restaurant_service_pins (employee_id, branch_id, role, pin_hash, pin_salt, locked_until, revoked_at) values ($1, 'khobar', 'kitchen', 'h', 's', null, null)",
            [kEmpId],
          );
          await admin.query(
            "insert into restaurant_service_sessions (token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at) values ($1, $2, 'khobar', 'kitchen', 'service', false, now() + interval '1 hour')",
            [kTokenHash, kEmpId],
          );
          await admin.query("select set_config('request.jwt.claim.email', $1, false)", [empId]);
          await admin.query("select set_config('nac.branch', 'khobar', false)");
          await admin.query("select set_config('nac.tenant', coalesce(public.restaurant_branch_tenant('khobar'), 'nac-local'), false)");
          await admin.query("insert into restaurant_tables (id, branch_id, label, active) values ($1, 'khobar', $2, true) on conflict (id) do nothing", ["khobar:pinq-" + kSuffix, "PINQ-" + kSuffix]);
          await admin.query("insert into restaurant_guests (id, branch_id, name) values ($1, 'khobar', 'PIN Queue Guest') on conflict (id) do nothing", [kGuestId]);
          await admin.query("insert into restaurant_reservations (id, branch_id, guest_id, party_size, status, table_id, revision) values ($1, 'khobar', $2, 2, 'seated', $3, 0)", [kResId, kGuestId, "khobar:pinq-" + kSuffix]);
          await admin.query("insert into restaurant_sessions (id, branch_id, reservation_id, table_id, status) values ($1, 'khobar', $2, $3, 'open')", [kSessId, kResId, "khobar:pinq-" + kSuffix]);
          await admin.query("insert into restaurant_orders (id, session_id, branch_id, status) values ($1, $2, 'khobar', 'open')", [kOrdId, kSessId]);
          await admin.query("insert into restaurant_bills (id, session_id, branch_id, status, finalized_at) values ($1, $2, 'khobar', 'closed_paid', now())", [kBillId, kSessId]);
          await admin.query("insert into restaurant_stations (branch_id, code, name, active) values ('khobar', 'kitchen', 'Kitchen', true) on conflict (branch_id, code) do update set active = true");
          const kStation = (await admin.query("select id from restaurant_stations where branch_id = 'khobar' and code = 'kitchen' and active = true limit 1")).rows[0];
          const kItem = (await admin.query(
            "select id from restaurant_submit_priced_item($1, 'olives-pinq', 'Olives', 1, null, null, 'pinq', 1600, '[]'::jsonb, 1600, 1600, 'SAR', null, $2)",
            [kOrdId, kStation.id],
          )).rows[0];
          await admin.query("update restaurant_order_items set status = 'served', collected_at = now(), delivered_at = now(), bill_id = $2 where id = $1", [kItem.id, kBillId]);
          results.pinKitchenQueued = await call("/act", kToken, { action: "setKitchenStatus", payload: [kOrdId, "queued"] });
          results.pinKitchenItemStatus = (await admin.query("select status from restaurant_order_items where id = $1", [kItem.id])).rows[0]?.status;
        } finally {
          await admin.query("delete from restaurant_order_items where order_id = $1", [kOrdId]).catch(() => {});
          await admin.query("delete from restaurant_bills where id = $1", [kBillId]).catch(() => {});
          await admin.query("delete from restaurant_orders where id = $1", [kOrdId]).catch(() => {});
          await admin.query("delete from restaurant_sessions where id = $1", [kSessId]).catch(() => {});
          await admin.query("delete from restaurant_reservations where id = $1", [kResId]).catch(() => {});
          await admin.query("delete from restaurant_guests where id = $1", [kGuestId]).catch(() => {});
          await admin.query("delete from restaurant_tables where id = $1", ["khobar:pinq-" + kSuffix]).catch(() => {});
          await admin.query("delete from restaurant_service_sessions where token_hash = $1", [kTokenHash]).catch(() => {});
          await admin.query("delete from restaurant_service_pins where employee_id = $1", [kEmpId]).catch(() => {});
          await admin.query("delete from restaurant_staff_grants where email = $1", [kEmpId]).catch(() => {});
        }

        process.stdout.write(JSON.stringify(results));
      } finally {
        await admin.query("delete from restaurant_service_sessions where token_hash = $1", [tokenHash]).catch(() => {});
        await admin.query("delete from restaurant_service_pins where employee_id = $1", [empId]).catch(() => {});
        await admin.query("delete from restaurant_staff_grants where email = $1", [empId]).catch(() => {});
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
    expect(out.pinCancelOrder).toEqual({ status: 400, body: { ok: false, reason: "management_session_required" } });
    expect(out.pinDiscountBill).toEqual({ status: 400, body: { ok: false, reason: "management_session_required" } });
    expect(out.pinCancelItem).toEqual({ status: 400, body: { ok: false, reason: "management_session_required" } });
    expect(out.pinCancelKitchen).toEqual({ status: 400, body: { ok: false, reason: "management_session_required" } });
    expect(out.aal1DiscountBill).toEqual({ status: 400, body: { ok: false, reason: "mfa_required" } });
    expect(out.aal1CancelItem).toEqual({ status: 400, body: { ok: false, reason: "mfa_required" } });
    expect(out.aal1CancelKitchen).toEqual({ status: 400, body: { ok: false, reason: "mfa_required" } });
    expect(out.aal2CancelItem.body.reason).not.toMatch(/management_session_required|mfa_required|role_forbidden|branch_forbidden/);
    expect(out.aal2CancelKitchen.body.reason).not.toMatch(/management_session_required|mfa_required|role_forbidden|branch_forbidden/);
    expect(out.expiredLockFlags.status).toBe(200);
    expect(out.expiredLockFlags.body.ok).toBe(true);
    expect(out.lockedState).toEqual({ status: 403, body: { ok: false, reason: "pin_locked", paymentCaptured: false } });
    expect(out.lockedAct).toEqual({ status: 403, body: { ok: false, reason: "pin_locked", paymentCaptured: false } });
    expect(out.demotedState).toEqual({ status: 403, body: { ok: false, reason: "role_forbidden", paymentCaptured: false } });
    expect(out.demotedAct).toEqual({ status: 403, body: { ok: false, reason: "role_forbidden", paymentCaptured: false } });
    expect(out.pinKitchenQueued).toEqual({ status: 400, body: { ok: false, reason: "status_invalid" } });
    expect(out.pinKitchenItemStatus).toBe("served");
  });
});

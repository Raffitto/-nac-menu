import fs from "fs";
import path from "path";
import pg from "pg";
import { previewAutomation } from "./commercial";
import {
  branchSettingChange,
  periodDraft,
  PHASE5_TEMPLATES,
  sandboxResult,
  templateDecision,
} from "./phase5Config";
import { handlePhase5Config } from "./phase5ConfigHandler";

const BRANCH = "phase5-config-rollback";
const session = { role: "manager", branchId: BRANCH, email: "phase5-config@nac.test" };

function readLocalEnv() {
  const file = path.resolve(__dirname, "../../../scripts/local-restaurant/.env");
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(file, "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

async function khobarSnapshot(client) {
  const counts = await client.query(
    `select
       (select count(*)::int from restaurant_branch_settings where branch_id = 'khobar') as settings,
       (select count(*)::int from restaurant_service_periods where branch_id = 'khobar') as periods,
       (select count(*)::int from restaurant_automations where branch_id = 'khobar') as automations,
       (select count(*)::int from restaurant_tasks where branch_id = 'khobar') as tasks,
       (select count(*)::int from restaurant_bills where branch_id = 'khobar') as bills,
       (select count(*)::int from restaurant_notifications where branch_id = 'khobar') as notifications,
       (select count(*)::int from restaurant_stations where branch_id = 'khobar') as stations,
       (select count(*)::int from restaurant_item_stations where branch_id = 'khobar') as item_stations`,
  );
  const tables = await client.query(
    `select to_regclass('public.restaurant_sandbox_tasks') as sandbox_tasks,
            to_regclass('public.restaurant_tax_proposals') as tax_proposals`,
  );
  return { counts: counts.rows[0], tables: tables.rows[0] };
}

async function sweepSynthetic(client) {
  const tables = [
    "restaurant_branch_settings",
    "restaurant_service_periods",
    "restaurant_automations",
    "restaurant_automation_sandbox",
    "restaurant_sandbox_tasks",
    "restaurant_tax_proposals",
  ];
  for (const table of tables) {
    const present = (await client.query("select to_regclass($1) as name", [`public.${table}`])).rows[0].name;
    if (!present) continue;
    await client.query(`delete from ${table} where branch_id = $1`, [BRANCH]);
  }
}

test("locked settings and financial templates do not become writable decisions", () => {
  expect(branchSettingChange("currency", "USD").reason).toBe("nac_configuration_locked");
  expect(branchSettingChange("tax_rate", "0.15").reason).toBe("tax_change_not_effective_dated");
  expect(branchSettingChange("brand", "Other").writes).toBe(0);
  expect(branchSettingChange("timezone", "Asia/Riyadh")).toMatchObject({ ok: true, saved: true, rewritesFinancialHistory: false });
  expect(templateDecision({ templateKey: "vip_arrival" }).status).toBe("inactive");
  expect(templateDecision({ templateKey: "vip_arrival", status: "active" }).reason).toBe("owner_approval_required");
  expect(templateDecision({ name: "Refund the bill", action: "refund" }).reason).toBe("financial_action_forbidden");
  expect(periodDraft({ name: "Dinner", startsAt: "18:00", endsAt: "23:00" }).active).toBe(false);
  expect(sandboxResult({ inserted: true })).toMatchObject({ liveTasksCreated: 0, notificationsSent: 0, sandboxTasksCreated: 1, duplicate: false });
  expect(sandboxResult({ inserted: false })).toMatchObject({ duplicate: true, sandboxTasksCreated: 0, liveTasksCreated: 0, notificationsSent: 0 });
  expect(previewAutomation({ id: "r", status: "inactive", action: "refund", when: "variance" }, { event: "variance" }).reason).toBe("financial_action_forbidden");
  expect(PHASE5_TEMPLATES).toHaveLength(6);
});

test("unknown configuration actions do nothing and a waiter cannot save", async () => {
  const query = jest.fn();
  expect(await handlePhase5Config({ query }, session, { action: "not_configured" })).toBeNull();
  const refused = await handlePhase5Config({ query }, { role: "waiter", branchId: "khobar", email: "waiter.khobar@nac.test" }, {
    action: "saveBranchSetting",
    key: "timezone",
    value: "Asia/Riyadh",
  });
  expect(refused.reason).toBe("settings_restricted");
  expect(query).not.toHaveBeenCalled();
});

test("allowed settings, inactive periods, templates, and sandbox tasks roll back", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const client = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
  });
  await client.connect();
  const before = await khobarSnapshot(client);
  let started = false;
  try {
    await client.query("begin");
    started = true;
    await client.query(fs.readFileSync(path.resolve(__dirname, "../../../scripts/local-restaurant/phase5-config.sql"), "utf8"));
    await client.query("select set_config('nac.branch', $1, true)", [BRANCH]);
    await client.query("set local role nac_restaurant_api");

    const saved = await handlePhase5Config(client, session, { action: "saveBranchSetting", key: "timezone", value: "Asia/Riyadh" });
    expect(saved).toMatchObject({ ok: true, saved: true, key: "timezone" });
    expect(await handlePhase5Config(client, session, { action: "saveBranchSetting", key: "currency", value: "USD" })).toMatchObject({
      reason: "nac_configuration_locked",
      writes: 0,
    });
    expect(await handlePhase5Config(client, session, { action: "saveBranchSetting", key: "tax_rate", value: "0.20" })).toMatchObject({
      reason: "tax_change_not_effective_dated",
      writes: 0,
    });
    expect(await handlePhase5Config(client, session, { action: "saveBranchSetting", key: "brand", value: "Other" })).toMatchObject({
      reason: "nac_configuration_locked",
      writes: 0,
    });

    const period = await handlePhase5Config(client, session, {
      action: "createServicePeriod",
      name: "Dinner",
      startsAt: "18:00",
      endsAt: "23:00",
      active: true,
    });
    expect(period.active).toBe(false);
    const storedPeriod = (await client.query("select active from restaurant_service_periods where id = $1 and branch_id = $2", [period.id, BRANCH])).rows[0];
    expect(storedPeriod.active).toBe(false);
    const listed = await handlePhase5Config(client, session, { action: "restaurantConfig" });
    expect(listed.empty).toBe(false);
    expect(listed.settings.timezone).toBe("Asia/Riyadh");
    expect(listed.periods).toEqual([expect.objectContaining({ name: "Dinner", active: false })]);
    expect(listed.displayName).toBe("NAC");

    for (const template of PHASE5_TEMPLATES) {
      const created = await handlePhase5Config(client, session, { action: "createTemplate", templateKey: template.key });
      expect(created).toMatchObject({ ok: true, status: "inactive", name: template.name });
    }
    const financial = await handlePhase5Config(client, session, { action: "createTemplate", name: "Refund the bill", actionKind: "refund" });
    expect(financial.reason).toBe("financial_action_forbidden");
    const financialRows = await client.query(
      "select count(*)::int as n from restaurant_automations where branch_id = $1 and action_kind = 'refund'",
      [BRANCH],
    );
    expect(financialRows.rows[0].n).toBe(0);
    const activation = await handlePhase5Config(client, session, { action: "setAutomationStatus", id: "unused", status: "active" });
    expect(activation.reason).toBe("owner_approval_required");
    const stillInactive = await client.query(
      "select count(*)::int as n from restaurant_automations where branch_id = $1 and status <> 'inactive'",
      [BRANCH],
    );
    expect(stillInactive.rows[0].n).toBe(0);

    await client.query("reset role");
    await client.query(
      `insert into restaurant_automations (id, branch_id, name, trigger_kind, action_kind, status, created_by)
       values ('auto-phase5-financial', $1, 'Refund the bill', 'variance', 'refund', 'inactive', $2)`,
      [BRANCH, session.email],
    );
    await client.query("set local role nac_restaurant_api");
    const financialRun = await handlePhase5Config(client, session, {
      action: "runSandbox",
      automationId: "auto-phase5-financial",
      title: "Refund the bill",
      duplicateKey: "phase5-financial-sandbox",
    });
    expect(financialRun).toMatchObject({ reason: "financial_action_forbidden", sandboxTasksCreated: 0, liveTasksCreated: 0, notificationsSent: 0 });
    const financialTasks = await client.query("select count(*)::int as n from restaurant_sandbox_tasks where duplicate_key = 'phase5-financial-sandbox'");
    expect(financialTasks.rows[0].n).toBe(0);

    const template = (await client.query(
      "select id from restaurant_automations where branch_id = $1 and name = 'VIP arrival'",
      [BRANCH],
    )).rows[0];
    const first = await handlePhase5Config(client, session, {
      action: "runSandbox",
      automationId: template.id,
      title: "VIP arrival",
      duplicateKey: "phase5-sandbox-once",
    });
    const second = await handlePhase5Config(client, session, {
      action: "runSandbox",
      automationId: template.id,
      title: "VIP arrival",
      duplicateKey: "phase5-sandbox-once",
    });
    expect(first).toMatchObject({ duplicate: false, liveTasksCreated: 0, notificationsSent: 0, sandboxTasksCreated: 1 });
    expect(second).toMatchObject({ duplicate: true, liveTasksCreated: 0, notificationsSent: 0, sandboxTasksCreated: 0 });
    const sandboxRows = await client.query("select count(*)::int as n from restaurant_sandbox_tasks where duplicate_key = 'phase5-sandbox-once'");
    expect(sandboxRows.rows[0].n).toBe(1);
    const liveTasks = await client.query("select count(*)::int as n from restaurant_tasks where branch_id = $1", [BRANCH]);
    expect(liveTasks.rows[0].n).toBe(0);
    const notices = await client.query("select count(*)::int as n from restaurant_notifications where branch_id = $1", [BRANCH]);
    expect(notices.rows[0].n).toBe(0);

    const proposed = await handlePhase5Config(client, session, { action: "proposeTax", effectiveOn: "2099-01-01" });
    expect(proposed).toMatchObject({ ok: true, billWrites: 0, appliedToBills: false });
    const past = await handlePhase5Config(client, session, { action: "proposeTax", effectiveOn: "2000-01-01" });
    expect(past).toMatchObject({ reason: "tax_change_not_effective_dated", billWrites: 0, writes: 0 });
    await client.query("reset role");
    const during = await khobarSnapshot(client);
    expect(during.counts).toEqual(before.counts);
  } finally {
    if (started) await client.query("rollback");
    await sweepSynthetic(client);
    await client.end();
  }

  const check = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
  });
  await check.connect();
  try {
    const after = await khobarSnapshot(check);
    expect(after.counts).toEqual(before.counts);
    expect(after.tables).toEqual(before.tables);
    const leftover = await check.query(
      "select count(*)::int as n from restaurant_branch_settings where branch_id = $1",
      [BRANCH],
    );
    expect(leftover.rows[0].n).toBe(0);
    const khobarSettings = await check.query(
      "select count(*)::int as n from restaurant_branch_settings where branch_id = 'khobar'",
    );
    expect(khobarSettings.rows[0].n).toBe(before.counts.settings);
  } finally {
    await check.end();
  }
}, 30000);

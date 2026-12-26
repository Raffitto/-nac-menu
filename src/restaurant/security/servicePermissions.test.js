import fs from "fs";
import path from "path";
import pg from "pg";
import { devFixtureAllowed } from "./devFixture";
import { managementLoginDecision, totpCode } from "./servicePin";
import { grantRoleForService, serviceActionAllowed } from "./servicePermissions";

test("a production build cannot activate the local password login", () => {
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NODE_ENV: "production" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", CONTEXT: "production" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NETLIFY: "true" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", RESTAURANT_AUTH_MODE: "supabase" })).toBe(false);
  expect(devFixtureAllowed({ LOCAL_RESTAURANT_DEMO: "1", NODE_ENV: "development" })).toBe(true);
});

test("a service PIN uses its own grant role and not a shared demo mailbox", () => {
  expect(grantRoleForService("waiter")).toBe("waiter");
  expect(grantRoleForService("runner")).toBe("food_runner");
  expect(grantRoleForService("reception")).toBe("host");
  expect(grantRoleForService("bar")).toBe("barista");
  expect(grantRoleForService("kitchen")).toBe("kitchen");
  expect(serviceActionAllowed("runner", "confirmAffogatoHandoff")).toBe(true);
  expect(serviceActionAllowed("food_runner", "confirmAffogatoHandoff")).toBe(true);
  expect(serviceActionAllowed("waiter", "confirmAffogatoHandoff")).toBe(false);
  const server = fs.readFileSync("scripts/local-restaurant/server.mjs", "utf8");
  const enroll = fs.readFileSync("scripts/local-restaurant/servicePinAuth.mjs", "utf8");
  expect(server).not.toContain("serviceGrantEmail");
  expect(server).not.toContain("@nac.test");
  expect(enroll).toContain("restaurant_ensure_service_grant");
  expect(enroll).toContain("pin_revoked");
  expect(enroll).toContain("restaurant_branch_tenants");
});

test("PIN enrollment does not create a management grant", async () => {
  const file = path.resolve("scripts/local-restaurant/.env");
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(file, "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  const api = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "nac_restaurant_api",
    password: env.LOCAL_API_ROLE_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await api.connect();
  try {
    await api.query("begin");
    await api.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
    await api.query("savepoint grant_insert");
    await expect(api.query("select public.restaurant_ensure_service_grant('synthetic-own-grant', 'khobar', 'waiter')")).rejects.toThrow(/service_grant_forbidden/);
    await api.query("rollback to savepoint grant_insert");
    await api.query("select set_config('request.jwt.claim.email', 'synthetic-own-grant', true)");
    const row = (await api.query(
      "select lower(email) as email, role from restaurant_staff_grants where lower(email) = 'synthetic-own-grant'",
    )).rows[0];
    expect(row).toBeUndefined();
    await api.query("rollback");
  } finally {
    await api.query("rollback").catch(() => {});
    await api.end();
  }
});

test("service PIN roles cannot open management or another station's money", () => {
  expect(serviceActionAllowed("manager", "setOwnerControls")).toBe(false);
  expect(serviceActionAllowed("manager", "saveLayout")).toBe(false);
  expect(serviceActionAllowed("manager", "seatParty")).toBe(true);
  expect(serviceActionAllowed("waiter", "recordSimulatedPayment")).toBe(false);
  expect(serviceActionAllowed("waiter", "seatParty")).toBe(true);
  expect(serviceActionAllowed("waiter", "transferTable")).toBe(false);
  expect(serviceActionAllowed("waiter", "updateReservation")).toBe(false);
  expect(serviceActionAllowed("host", "transferTable")).toBe(true);
  expect(serviceActionAllowed("manager", "updateReservation")).toBe(true);
  expect(serviceActionAllowed("kitchen", "setKitchenStatus")).toBe(true);
  expect(serviceActionAllowed("kitchen", "recordRefund")).toBe(false);
  expect(serviceActionAllowed("bar", "setItemStatus")).toBe(true);
  expect(serviceActionAllowed("waiter", "routeItem")).toBe(false);
  expect(serviceActionAllowed("cashier", "routeItem")).toBe(false);
  expect(serviceActionAllowed("kitchen", "routeItem")).toBe(false);
  expect(serviceActionAllowed("manager", "routeItem")).toBe(true);
  expect(serviceActionAllowed("cashier", "recordSimulatedPayment")).toBe(true);
  expect(serviceActionAllowed("cashier", "setKitchenStatus")).toBe(false);
  expect(serviceActionAllowed("reception", "reserve")).toBe(true);
  expect(serviceActionAllowed("waiter", "markServed")).toBe(true);
  expect(serviceActionAllowed("runner", "markServed")).toBe(true);
  expect(serviceActionAllowed("food_runner", "markServed")).toBe(true);
  expect(serviceActionAllowed("cashier", "markServed")).toBe(false);
  expect(serviceActionAllowed("host", "markServed")).toBe(false);
});

test("management MFA rejects a missing, wrong, or expired code", () => {
  const at = Date.UTC(2026, 10, 21, 12, 0, 0);
  const secret = "synthetic-management-factor";
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "", mfaSecret: "" }).reason).toBe("mfa_not_enrolled");
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "000000", mfaSecret: secret, at }).reason).toBe("mfa_failed");
  const expired = totpCode(secret, at - 120 * 1000);
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: expired, mfaSecret: secret, at }).reason).toBe("mfa_failed");
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: totpCode(secret, at), mfaSecret: secret, at }).ok).toBe(true);
});

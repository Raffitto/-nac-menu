import fs from "fs";
import path from "path";
import { localDemoSessionAllowed } from "../localDemoAccess";
import {
  DEV_SESSION_LOOKUP_SQL,
  PASSWORD_LOGIN_LIMIT,
  POLLED_PATHS,
  REVOKE_DEV_SESSION_SQL,
  ROTATE_GUEST_JOIN_SQL,
  applyJoinRotation,
  devSessionVisible,
  isPolledPath,
  ownerAuthorized,
  passwordLoginLimited,
  publicHealthBody,
  revokeSessionRow,
  rotateJoinAuthorized,
} from "./accessControls";

const OWNERS = new Set([
  "raffi@nac.com",
  "raffiazarian@gmail.com",
  "raffiazarian2@gmail.com",
  "raffi@nac-khobar.com",
]);

test("password login attempts are limited in memory and polled routes are not", () => {
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  expect(server).toContain("passwordLoginLimited(loginAttempts, body.email)");
  expect(server).not.toContain("limitedAuth");
  expect(server).not.toContain("function limitedLogin");
  const attempts = new Map();
  const now = 1_700_000_000_000;
  for (let attempt = 0; attempt < PASSWORD_LOGIN_LIMIT; attempt += 1) {
    expect(passwordLoginLimited(attempts, "Manager.Khobar@nac.test", now + attempt)).toBe(false);
  }
  expect(passwordLoginLimited(attempts, "manager.khobar@nac.test", now + PASSWORD_LOGIN_LIMIT)).toBe(true);
  expect(passwordLoginLimited(attempts, "waiter.khobar@nac.test", now)).toBe(false);
  expect(POLLED_PATHS).toEqual(["/state", "/connected/inbox", "/health"]);
  expect(isPolledPath("/state")).toBe(true);
  expect(isPolledPath("/connected/inbox")).toBe(true);
  expect(isPolledPath("/health")).toBe(true);
  expect(isPolledPath("/login")).toBe(false);
});

test("health stays free of guest data and request counters", () => {
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  expect(server).toContain("publicHealthBody({");
  expect(server).not.toMatch(/pathname === "\/health"[\s\S]{0,400}usage/);
  const body = publicHealthBody({ databaseUp: true, authMode: "local", demo: true });
  expect(Object.keys(body).sort()).toEqual(["database", "db", "demo", "ok", "production", "realtime"]);
  expect(body).toEqual({
    ok: true,
    database: "local",
    production: false,
    db: "up",
    demo: true,
    realtime: "events",
  });
  expect(JSON.stringify(body)).not.toMatch(/guest|join_code|request|counter|email/i);
  expect(publicHealthBody({ databaseUp: false, authMode: "supabase", demo: false }).database).toBe("supabase");
});

test("OWNER_EMAILS stays the owner gate and the Khobar manager is not an owner", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/guestAccess.mjs"), "utf8");
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  expect(source).toContain("export const OWNER_EMAILS");
  expect(source).toContain("raffi@nac.com");
  expect(source).not.toContain("manager.khobar@nac.test");
  expect(server).toContain("ownerAuthorized(email, OWNER_EMAILS)");
  expect(ownerAuthorized("manager.khobar@nac.test", OWNERS)).toBe(false);
  expect(ownerAuthorized("  Raffi@NAC.com ", OWNERS)).toBe(true);
  expect(ownerAuthorized("waiter.khobar@nac.test", OWNERS)).toBe(false);
});

test("a revoked token fails the existing session lookup", () => {
  const now = new Date("2026-11-19T00:00:00Z");
  const grant = {
    email: "manager.khobar@nac.test",
    role: "manager",
    branch_id: "khobar",
    revoked_at: null,
  };
  const active = {
    token_hash: "abc",
    email: "manager.khobar@nac.test",
    role: "manager",
    branch_id: "khobar",
    revoked_at: null,
    expires_at: "2026-11-19T12:00:00Z",
  };
  expect(devSessionVisible(active, grant, now)).toBe(true);
  const revoked = revokeSessionRow(active, "2026-11-19T00:05:00Z");
  expect(revoked.revoked).toBe(true);
  expect(devSessionVisible(revoked, grant, new Date("2026-11-19T00:06:00Z"))).toBe(false);
  expect(active.revoked_at).toBeNull();
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  expect(server).toContain("DEV_SESSION_LOOKUP_SQL");
  expect(server).toContain("STAFF_GRANT_LOOKUP_SQL");
  expect(server).toContain("revokeCurrentDevSession");
  expect(DEV_SESSION_LOOKUP_SQL).toContain("restaurant_lookup_dev_session");
  const boundary = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/phase60-security.sql"), "utf8");
  expect(boundary).toContain("s.revoked_at is null");
  expect(boundary).toContain("s.expires_at > now()");
  expect(REVOKE_DEV_SESSION_SQL).toContain("restaurant_revoke_dev_session");
  const revokeSql = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/phase610-revoke-dev-session.sql"), "utf8");
  expect(revokeSql).toContain("where token_hash = p_hash and revoked_at is null");
});

test("a manager rotates one guest join code and leaves other null expiries", () => {
  const now = new Date("2026-11-19T00:00:00Z");
  const checkouts = [
    { id: "checkout-a", branch_id: "khobar", join_code_hash: "old", join_code_expires_at: null },
    { id: "checkout-b", branch_id: "khobar", join_code_hash: "keep", join_code_expires_at: null },
    { id: "checkout-a", branch_id: "riyadh", join_code_hash: "other-branch", join_code_expires_at: null },
  ];
  expect(rotateJoinAuthorized("waiter")).toBe(false);
  expect(rotateJoinAuthorized("manager")).toBe(true);
  expect(rotateJoinAuthorized("administrator")).toBe(true);
  const { checkouts: next, rotated } = applyJoinRotation(checkouts, {
    id: "checkout-a",
    branchId: "khobar",
    nextHash: "replacement",
    now,
  });
  expect(rotated).toBe(1);
  expect(next[0].join_code_hash).toBe("replacement");
  expect(new Date(next[0].join_code_expires_at).getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000);
  expect(next[1]).toEqual(checkouts[1]);
  expect(next[2]).toEqual(checkouts[2]);
  expect(ROTATE_GUEST_JOIN_SQL).toContain("where id = $1 and branch_id = $2");
  expect(ROTATE_GUEST_JOIN_SQL).toContain("join_code_expires_at = now() + interval '24 hours'");
  expect(ROTATE_GUEST_JOIN_SQL).not.toMatch(/join_code_expires_at is null/);
});

test("passwordless demo login stays on loopback when a LAN flag is set", () => {
  expect(localDemoSessionAllowed({
    demoEnabled: true,
    hostedPlatform: false,
    remoteAddress: "192.168.1.20",
    hostHeader: "192.168.1.20:4197",
    origin: "http://192.168.1.20:4196",
    lanEnabled: true,
  })).toBe(false);
  expect(localDemoSessionAllowed({
    demoEnabled: true,
    hostedPlatform: false,
    remoteAddress: "127.0.0.1",
    hostHeader: "127.0.0.1:4197",
    origin: "http://localhost:4196",
    lanEnabled: true,
  })).toBe(true);
});

test("SSE /events shares one LISTEN client and cleans up on response close", () => {
  const server = fs.readFileSync(path.join(process.cwd(), "scripts/local-restaurant/server.mjs"), "utf8");
  const eventsStart = server.indexOf('if (url.pathname === "/events" && req.method === "GET")');
  const eventsEnd = server.indexOf('if (url.pathname === "/logout"', eventsStart);
  expect(eventsStart).toBeGreaterThan(-1);
  expect(eventsEnd).toBeGreaterThan(eventsStart);
  const eventsBlock = server.slice(eventsStart, eventsEnd);
  expect(eventsBlock).toContain("await ensureSseListener()");
  expect(eventsBlock).toContain('res.once?.("close", sub.cleanup)');
  expect(eventsBlock).toContain('req.socket?.once?.("close", sub.cleanup)');
  expect(eventsBlock).not.toContain("new pg.Client");
  expect(eventsBlock).not.toContain('req.on("close"');
  expect(server).toContain("if (sseSubscribers.size === 0 && sseListener)");
  expect(server).toContain("if (notice?.branchId !== sub.branchId) continue;");
});

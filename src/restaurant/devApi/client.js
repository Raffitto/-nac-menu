import { supabase } from "../../lib/supabase";
import { readPersistedAuthSession } from "../../lib/platformAuth";
import { assertHostedFrontendConfig, assertMainSiteFrontendConfig } from "../security/stagingTarget";
import { restaurantApiBase, usesHostedRestaurantAuth } from "./endpoint";
import { pinPadHostAllowed } from "../stagingMode";

const KEY = "nac-dev-restaurant-token";
const BRANCH_KEY = "nac-restaurant-branch";

export function devToken() {
  if (typeof sessionStorage === "undefined") return "";
  return sessionStorage.getItem(KEY) || "";
}

export function setDevToken(token) {
  sessionStorage.setItem(KEY, token || "");
}

export function setRestaurantBranch(branchId) {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(BRANCH_KEY, branchId || "");
}

function persistedTokenCurrent() {
  const session = readPersistedAuthSession();
  const token = session?.access_token || "";
  if (!token.includes(".")) return "";
  const expMs = Number(session.expires_at) > 1e12
    ? Number(session.expires_at)
    : Number(session.expires_at) * 1000;
  if (Number.isFinite(expMs) && expMs <= Date.now()) return "";
  return token;
}

function hostedFrontendEnv() {
  return {
    REACT_APP_RESTAURANT_HOSTED: process.env.REACT_APP_RESTAURANT_HOSTED,
    REACT_APP_RESTAURANT_MAIN_SITE: process.env.REACT_APP_RESTAURANT_MAIN_SITE,
    REACT_APP_SUPABASE_URL: process.env.REACT_APP_SUPABASE_URL,
    REACT_APP_DATABASE_URL: process.env.REACT_APP_DATABASE_URL,
    REACT_APP_RESTAURANT_DATABASE_URL: process.env.REACT_APP_RESTAURANT_DATABASE_URL,
    REACT_APP_SUPABASE_SERVICE_ROLE: process.env.REACT_APP_SUPABASE_SERVICE_ROLE,
    REACT_APP_SUPABASE_SERVICE_ROLE_KEY: process.env.REACT_APP_SUPABASE_SERVICE_ROLE_KEY,
    REACT_APP_SERVICE_ROLE: process.env.REACT_APP_SERVICE_ROLE,
    REACT_APP_SERVICE_ROLE_KEY: process.env.REACT_APP_SERVICE_ROLE_KEY,
    REACT_APP_SUPABASE_DB_PASSWORD: process.env.REACT_APP_SUPABASE_DB_PASSWORD,
  };
}

async function authorizationHeader() {
  const service = devToken();
  const pinHost = typeof window !== "undefined" && pinPadHostAllowed(window.location.hostname);
  if (pinHost && service) return `Bearer ${service}`;
  if (process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1") {
    if (!supabase || !assertMainSiteFrontendConfig(hostedFrontendEnv()).ok) return "";
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token || "";
    return token.includes(".") ? `Bearer ${token}` : "";
  }
  if (usesHostedRestaurantAuth() && supabase && assertHostedFrontendConfig(hostedFrontendEnv()).ok) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token || "";
    if (token.includes(".")) return `Bearer ${token}`;
  }
  const management = persistedTokenCurrent();
  if (management) return `Bearer ${management}`;
  return devToken() ? `Bearer ${devToken()}` : "";
}

async function request(path, body, tokenOverride) {
  const base = restaurantApiBase();
  if (!base) return { ok: false, reason: "service_unavailable" };
  try {
    const headers = {
      "content-type": "application/json",
    };
    const auth = tokenOverride ? `Bearer ${tokenOverride}` : await authorizationHeader();
    // Omit empty Authorization — Safari is strict about CORS preflight for unused auth headers.
    if (auth) headers.authorization = auth;
    const branch = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(BRANCH_KEY) : "";
    if (branch) headers["x-nac-branch"] = branch;
    const response = await fetch(`${base}${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (payload && typeof payload === "object") return payload;
    if (!response.ok) {
      return {
        ok: false,
        reason: response.status === 401 ? "sign_in_failed" : "service_unavailable",
        status: response.status,
      };
    }
    return { ok: false, reason: "service_unavailable", status: response.status };
  } catch {
    return { ok: false, reason: "service_unavailable" };
  }
}

export function devLogin(email, password, role) {
  if (!String(password || "").length) {
    return Promise.resolve({ ok: false, reason: "password_required" });
  }
  return request("/login", { email, password, role });
}

export function devPinLogin({ employeeId, pin, branchId, deviceSecret }) {
  return request("/service/pin/login", { employeeId, pin, branchId, deviceSecret });
}

export function devPinPadLogin({ pin, deviceSecret }) {
  return request("/service/pin/pad", { pin, deviceSecret });
}

export function devPinSync({ deviceSecret } = {}) {
  return request("/service/pin/sync", { deviceSecret: deviceSecret || "" });
}

export function devPinBind({ managerPin, attemptKey }) {
  return request("/service/pin/bind", { managerPin, attemptKey });
}

export function devDemoLogin(email, role) {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      return Promise.resolve({ ok: false, reason: "demo_session_local_only" });
    }
  }
  return request("/demo-session", { email, role });
}

export function devRealtimeConfig() {
  return request("/service/realtime");
}

export function devState(revision) {
  const query = Number.isInteger(revision) ? `?revision=${revision}` : "";
  return request(`/state${query}`);
}

export function devAct(action, payload, expectedRevision) {
  return request("/act", { action, payload, expectedRevision });
}

export function devIntelligence(body) {
  return request("/connected/intelligence", body);
}

export async function devManagerAct(action, payload) {
  const base = restaurantApiBase();
  if (!base) return { ok: false, reason: "service_unavailable" };
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return { ok: false, reason: "demo_session_local_only" };
  }
  const signed = await request("/demo-session", { email: "manager.khobar@nac.test", role: "manager" });
  if (!signed?.token) return signed || { ok: false, reason: "sign_in_failed" };
  return request("/act", { action, payload }, signed.token);
}

export function devJson(path, body) {
  return request(path, body || {});
}

export function devListen(onEvent) {
  const base = restaurantApiBase();
  if (usesHostedRestaurantAuth() || !base || typeof fetch === "undefined" || !devToken()) return () => {};
  const controller = new AbortController();
  fetch(`${base}/events`, {
    headers: { authorization: `Bearer ${devToken()}` },
    signal: controller.signal,
  }).then(async (response) => {
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.includes("data:")) {
        buffer = "";
        onEvent();
      }
    }
  }).catch(() => {});
  return () => controller.abort();
}

/**
 * NAC OS platform authentication helpers — session bootstrap, error copy, timeouts.
 * Does not replace Supabase Auth; wraps existing client behavior for production UX.
 */

import { supabase } from "./supabase";
import { invalidateDashboardQueryCache } from "../dashboard/services/dashboardQueryCache";
import { clearSessionIntelligenceCaches } from "../dashboard/utils/intelligenceCache";
import { clearSessionBranchQueryCaches } from "./branchQueryCache";

// Browser caches are not an authorization boundary. A new account must
// never reuse a result (or in-flight load) from the previous RLS session.
let cacheSessionIdentity;
export function platformSessionIdentity(session) {
  const user = session?.user;
  return user?.id ? String(user.id) : user?.email ? String(user.email).toLowerCase() : null;
}

export function syncPlatformCacheSession(session, { force = false } = {}) {
  const identity = platformSessionIdentity(session);
  if (!force && identity === cacheSessionIdentity) return;
  cacheSessionIdentity = identity;
  invalidateDashboardQueryCache();
  clearSessionIntelligenceCaches();
  clearSessionBranchQueryCaches();
}

// A verified empty SDK session must not be resurrected by an old local
// storage envelope on a subsequent mount. A different/verified session
// can still bootstrap normally.
let rejectedPersistedToken = null;
let pendingNullToken = null;
function rejectPersistedSession(previous) {
  rejectedPersistedToken = readPersistedAuthSession()?.access_token || previous?.access_token || rejectedPersistedToken;
  pendingNullToken = null;
}
export function readInitialPlatformSession() {
  const persisted = readPersistedAuthSession();
  return persisted && (persisted.access_token === rejectedPersistedToken || persisted.access_token === pendingNullToken) ? null : persisted;
}

function permitsDegradedFallback(error) {
  const message = String(error?.message || "").toLowerCase();
  const code = String(error?.code || "");
  // A known-invalid/revoked session is not an availability outage.
  return error?.name !== "AuthSessionMissingError" &&
    ![401, 403].includes(Number(error?.status)) &&
    !["session_not_found", "refresh_token_not_found", "refresh_token_already_used", "invalid_grant"].includes(code) &&
    !/(auth session missing|session not found|invalid refresh token|refresh token not found|jwt expired)/.test(message);
}

const DEFAULT_SESSION_TIMEOUT_MS = 12_000;
export const AUTH_STORAGE_KEY = "nac-menu-supabase-auth";

export function isBrowserOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** User-facing Supabase configuration message (no dev file paths in production). */
export function formatSupabaseSetupMessage() {
  if (process.env.NODE_ENV === "production") {
    return "Platform authentication is temporarily unavailable. Contact your NAC administrator.";
  }
  return "Add REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_ANON_KEY to your local environment configuration.";
}

/** Map Supabase / network errors to executive-friendly copy. */
export function mapAuthError(raw) {
  if (isBrowserOffline()) {
    return "You appear to be offline. Reconnect and try again.";
  }
  const msg = String(raw || "").trim();
  const lower = msg.toLowerCase();
  if (!msg) return "Unable to sign in. Try again.";
  if (lower.includes("invalid login") || lower.includes("invalid credentials")) {
    return "Email or password is incorrect.";
  }
  if (lower.includes("email not confirmed")) {
    return "Confirm your email address before signing in.";
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (
    lower.includes("jwt expired")
    || lower.includes("session has expired")
    || lower.includes("invalid refresh token")
    || lower.includes("refresh token not found")
  ) {
    return "Session expired — sign in again";
  }
  if (lower.includes("user not found")) {
    return "No account found for this email.";
  }
  if (
    lower.includes("fetch") ||
    lower.includes("network") ||
    lower.includes("failed to fetch") ||
    lower.includes("timeout")
  ) {
    return "Connection issue. Check your network and try again.";
  }
  return msg;
}

/**
 * Read the locally persisted Supabase session without a network round-trip.
 * A timeout on getSession is not proof this session is invalid.
 */
export function readPersistedAuthSession(storageKey = AUTH_STORAGE_KEY) {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const session = parsed?.currentSession && parsed.currentSession.access_token
      ? parsed.currentSession
      : parsed;
    if (!session?.access_token || !session?.user) return null;
    const expMs = Number(session.expires_at) > 1e12
      ? Number(session.expires_at)
      : Number(session.expires_at) * 1000;
    if (Number.isFinite(expMs) && expMs < Date.now() - 24 * 60 * 60 * 1000 && !session.refresh_token) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function withTimeout(promise, ms = DEFAULT_SESSION_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    Promise.resolve(promise)
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/** Validate REACT_APP_RBAC_USERS JSON without throwing at import time. */
export function validateRbacUsersEnv() {
  try {
    const raw = process.env.REACT_APP_RBAC_USERS;
    if (!raw || !String(raw).trim()) return { ok: true };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { ok: false, reason: "malformed" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

/**
 * Bootstrap session + subscribe to auth changes.
 * @param {(state: { session: object|null, checked: boolean, issue?: string|null }) => void} onChange
 * @returns {() => void} unsubscribe
 */
export function subscribePlatformSession(onChange) {
  if (!supabase) {
    const emitLocal = () => {
      const persisted = readPersistedAuthSession();
      const local = typeof window !== "undefined"
        && (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost" || window.location.hostname === "::1")
        && process.env.NODE_ENV !== "production"
        && persisted?.access_token?.includes(".");
      const session = local ? persisted : null;
      syncPlatformCacheSession(session);
      onChange({ session, checked: true, issue: local ? null : "not_configured" });
    };
    emitLocal();
    if (typeof window === "undefined") return () => {};
    window.addEventListener("nac-platform-session", emitLocal);
    return () => window.removeEventListener("nac-platform-session", emitLocal);
  }

  let cancelled = false;
  let authEventVersion = 0;
  let bootstrapStatus = "pending";
  const persisted = readInitialPlatformSession();
  const canFallback = () => Boolean(persisted && persisted.access_token !== rejectedPersistedToken);
  const bootAt = typeof performance !== "undefined" ? performance.now() : 0;

  const emit = (session, extra = {}, cacheOptions) => {
    if (cancelled) return;
    syncPlatformCacheSession(session, cacheOptions);
    onChange({ session, checked: true, issue: null, ...extra });
  };

  if (persisted) {
    emit(persisted, { source: "persisted" });
  }

  const bootstrapVersion = authEventVersion;
  (async () => {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const { data, error } = await withTimeout(supabase.auth.getSession());
      const ms = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - started);
      if (typeof window !== "undefined") {
        window.__NAC_AUTH_BOOT__ = {
          persisted: Boolean(persisted),
          getSessionMs: ms,
          issue: error?.message || null,
          fromBootMs: Math.round((typeof performance !== "undefined" ? performance.now() : 0) - bootAt),
        };
      }
      if (cancelled || authEventVersion !== bootstrapVersion) return;
      if (error) {
        bootstrapStatus = "degraded";
        if (canFallback() && permitsDegradedFallback(error)) {
          pendingNullToken = null;
          emit(persisted, { issue: "verification_degraded", source: "persisted" });
          return;
        }
        if (!permitsDegradedFallback(error)) rejectPersistedSession(persisted);
        emit(null, { issue: mapAuthError(error.message) });
        return;
      }
      bootstrapStatus = "verified";
      const verifiedSession = data?.session ?? null;
      if (verifiedSession) {
        rejectedPersistedToken = null;
        pendingNullToken = null;
      } else rejectPersistedSession(persisted);
      emit(verifiedSession, { source: "getSession" });
    } catch (e) {
      if (cancelled || authEventVersion !== bootstrapVersion) return;
      bootstrapStatus = "degraded";
      const timedOut = e?.message === "timeout";
      if (canFallback() && permitsDegradedFallback(e)) {
        pendingNullToken = null;
        emit(persisted, {
          issue: timedOut ? "verification_degraded" : "verification_degraded",
          source: "persisted",
        });
        if (typeof window !== "undefined") {
          window.__NAC_AUTH_BOOT__ = {
            ...(window.__NAC_AUTH_BOOT__ || {}),
            persisted: true,
            getSessionMs: Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - started),
            issue: timedOut ? "verification_degraded" : "session_failed",
          };
        }
        return;
      }
      if (!permitsDegradedFallback(e)) rejectPersistedSession(persisted);
      emit(null, { issue: timedOut ? "session_timeout" : "session_failed" });
    }
  })();

  const authSub = supabase.auth.onAuthStateChange((event, nextSession) => {
    if (event === "SIGNED_OUT") {
      authEventVersion += 1;
      rejectPersistedSession(persisted);
      emit(null, {}, { force: true });
      return;
    }
    if (event === "TOKEN_REFRESHED" || event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "USER_UPDATED") {
      if (nextSession) {
        authEventVersion += 1;
        rejectedPersistedToken = null;
        pendingNullToken = null;
        emit(nextSession, { source: event }, { force: event === "USER_UPDATED" });
        return;
      }
      // auth-js also emits INITIAL_SESSION/null on restoration errors.
      // Suppress stale UI now but let the pending getSession distinguish
      // verified absence from a genuine degraded/error fallback.
      if (event === "INITIAL_SESSION" && authEventVersion !== bootstrapVersion) return;
      if (event === "INITIAL_SESSION" && bootstrapStatus === "pending") {
        pendingNullToken = readPersistedAuthSession()?.access_token || persisted?.access_token || pendingNullToken;
        emit(null, { source: event });
        return;
      }
      if (event === "INITIAL_SESSION" && bootstrapStatus === "degraded" && canFallback()) return;
      authEventVersion += 1;
      rejectPersistedSession(persisted);
      emit(null, { source: event });
    }
  });

  return () => {
    cancelled = true;
    authSub?.data?.subscription?.unsubscribe?.();
  };
}

export async function signOutPlatform() {
  if (!supabase) return;
  rejectPersistedSession();
  syncPlatformCacheSession(null, { force: true });
  await supabase.auth.signOut();
}

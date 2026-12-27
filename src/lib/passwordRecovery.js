/**
 * Supabase Auth password recovery — redirect URLs and session hydration.
 * RBAC is email-based only; password reset does not change roles or branch scope.
 */

import { supabase } from "./supabase";
import { hasPendingDriveOAuth, isDriveOAuthCallback } from "./driveOAuthCallback";

const DEFAULT_LOCAL_RESET = "http://localhost:3000/reset-password";

/** Canonical production reset page — must match Supabase Auth → Redirect URLs. */
export const PRODUCTION_PASSWORD_RESET_URL = "https://nac-os.netlify.app/reset-password";

export const STAGING_PASSWORD_RESET_URL = "https://nac-os-staging.netlify.app/reset-password";

/** Production Netlify sites that should be allowlisted in Supabase Auth → URL Configuration. */
export const SUPABASE_AUTH_REDIRECT_ALLOWLIST = [
  "http://localhost:3000/reset-password",
  "http://127.0.0.1:3000/reset-password",
  PRODUCTION_PASSWORD_RESET_URL,
  STAGING_PASSWORD_RESET_URL,
  "https://nacmenu.netlify.app/reset-password",
  "https://nac-khobar-reviews.netlify.app/reset-password",
  "https://nacriyadh.netlify.app/reset-password",
  "https://nac-jeddah.netlify.app/reset-password",
  "https://nacos.netlify.app/reset-password",
];

function allowlistedResetUrl(candidate) {
  const url = String(candidate || "").trim().replace(/\/$/, "");
  return SUPABASE_AUTH_REDIRECT_ALLOWLIST.includes(url) ? url : "";
}

function defaultResetUrl() {
  if (process.env.REACT_APP_NAC_STAGING === "1") return STAGING_PASSWORD_RESET_URL;
  return process.env.NODE_ENV === "development" ? DEFAULT_LOCAL_RESET : PRODUCTION_PASSWORD_RESET_URL;
}

/** The redirect is always one of the allowlisted reset pages. An unknown origin or override never becomes the redirect. */
export function getPasswordResetRedirectUrl() {
  const explicit = allowlistedResetUrl(process.env.REACT_APP_AUTH_RESET_URL);
  if (explicit) return explicit;
  if (typeof window !== "undefined" && window.location?.origin) {
    const origin = window.location.origin.replace(/\/$/, "");
    const current = allowlistedResetUrl(`${origin}/reset-password`);
    if (current) return current;
  }
  return defaultResetUrl();
}

function paramsFrom(raw) {
  const text = String(raw || "");
  const trimmed = text.startsWith("?") || text.startsWith("#") ? text.slice(1) : text;
  return new URLSearchParams(trimmed);
}

function emptyRecoveryCallback() {
  return {
    type: "",
    code: "",
    tokenHash: "",
    accessToken: "",
    refreshToken: "",
    error: "",
    errorCode: "",
    description: "",
    isRecovery: false,
    expired: false,
  };
}

function normalizeRecoveryPathname(pathname) {
  return String(pathname || "").replace(/\/$/, "") || "";
}

/** Detect a Supabase recovery callback without treating an ordinary login as recovery. */
export function readRecoveryCallback({ pathname = "", search = "", hash = "" } = {}) {
  if (isDriveOAuthCallback({ pathname, search, hasPending: hasPendingDriveOAuth() })) {
    return emptyRecoveryCallback();
  }

  const query = paramsFrom(search);
  const fragment = paramsFrom(hash);
  const type = String(query.get("type") || fragment.get("type") || "").toLowerCase();
  const errorCode = String(query.get("error_code") || fragment.get("error_code") || "").toLowerCase();
  const error = String(query.get("error") || fragment.get("error") || "").toLowerCase();
  const description = query.get("error_description") || fragment.get("error_description") || "";
  const onResetPath = normalizeRecoveryPathname(pathname) === "/reset-password";
  const code = query.get("code") || "";
  return {
    type,
    code,
    tokenHash: query.get("token_hash") || fragment.get("token_hash") || "",
    accessToken: fragment.get("access_token") || "",
    refreshToken: fragment.get("refresh_token") || "",
    error,
    errorCode,
    description,
    isRecovery: type === "recovery"
      || (Boolean(code) && (onResetPath || type === "recovery"))
      || (Boolean(query.get("token_hash") || fragment.get("token_hash")) && type === "recovery")
      || errorCode === "otp_expired",
    expired: errorCode === "otp_expired" || (onResetPath && error === "access_denied"),
  };
}

export async function requestPasswordResetEmail(supabase, email) {
  if (!supabase) {
    return { ok: false, error: "Supabase is not configured." };
  }
  const trimmed = String(email || "").trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: "Enter your email address." };
  }
  const redirectTo = getPasswordResetRedirectUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
    redirectTo,
  });
  if (error) {
    return { ok: false, error: error.message || "Could not send reset email." };
  }
  return { ok: true };
}

/** Forgot-password UI entry. Never logs the address. */
export async function sendPasswordRecovery(email) {
  const trimmed = String(email || "").trim().toLowerCase();
  return requestPasswordResetEmail(supabase, trimmed);
}

export async function hydrateRecoverySession(supabase) {
  if (!supabase) {
    return { ok: false, reason: "no_client" };
  }

  try {
    const callback = readRecoveryCallback({
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
    });
    const clearUrl = () => {
      window.history.replaceState({}, document.title, window.location.pathname);
    };
    if (callback.expired) {
      clearUrl();
      return { ok: false, reason: "expired", error: "This reset link is invalid or has expired." };
    }
    if (callback.code) {
      const { error } = await supabase.auth.exchangeCodeForSession(callback.code);
      clearUrl();
      if (!error) return { ok: true, mode: "recovery" };
      return { ok: false, reason: "exchange_failed", error: "This reset link is invalid or has expired." };
    }
    if (callback.tokenHash && callback.type === "recovery") {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: callback.tokenHash,
        type: "recovery",
      });
      clearUrl();
      if (!error) return { ok: true, mode: "recovery" };
      return { ok: false, reason: "exchange_failed", error: "This reset link is invalid or has expired." };
    }
    if (callback.accessToken && callback.refreshToken && callback.type === "recovery") {
      const { error } = await supabase.auth.setSession({
        access_token: callback.accessToken,
        refresh_token: callback.refreshToken,
      });
      clearUrl();
      if (!error) return { ok: true, mode: "recovery" };
      return { ok: false, reason: "session_failed", error: "This reset link is invalid or has expired." };
    }

    if (window.location.pathname.replace(/\/$/, "") === "/reset-password") {
      const { data, error } = await supabase.auth.getSession();
      if (error) return { ok: false, reason: "session_failed", error: "This reset link is invalid or has expired." };
      if (data.session) return { ok: true, mode: "session" };
    }
    return { ok: false, reason: "missing_recovery" };
  } catch {
    return { ok: false, reason: "unexpected", error: "This reset link is invalid or has expired." };
  }
}

export async function updatePasswordFromRecovery(supabase, password) {
  if (!supabase) {
    return { ok: false, error: "Supabase is not configured." };
  }
  const next = String(password || "");
  if (next.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) {
    return { ok: false, error: error.message || "Could not update password." };
  }
  await supabase.auth.signOut();
  return { ok: true };
}

export function passwordsMatch(password, confirm) {
  return String(password || "") === String(confirm || "") && String(password || "").length > 0;
}

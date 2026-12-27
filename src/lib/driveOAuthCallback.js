/**
 * Google Drive OAuth callback helpers.
 * Drive reconnect returns to the current NAC OS path with Google's `code`/`scope`/`state`.
 * That callback must never be treated as Supabase password recovery.
 */

export const DRIVE_OAUTH_PENDING_KEY = "nac_drive_oauth_pending_v1";
export const DRIVE_OAUTH_PENDING_TTL_MS = 15 * 60 * 1000;

function paramsFrom(raw) {
  const text = String(raw || "");
  const trimmed = text.startsWith("?") || text.startsWith("#") ? text.slice(1) : text;
  return new URLSearchParams(trimmed);
}

function normalizePathname(pathname) {
  return String(pathname || "/").replace(/\/$/, "") || "/";
}

function storage() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

export function markDriveOAuthPending({ returnView } = {}) {
  try {
    const store = storage();
    if (!store) return;
    store.setItem(
      DRIVE_OAUTH_PENDING_KEY,
      JSON.stringify({
        returnView: String(returnView || "overview"),
        startedAt: Date.now(),
        origin: typeof window !== "undefined" ? window.location.origin : "",
      }),
    );
  } catch {
    // sessionStorage can throw in private mode or when blocked.
  }
}

export function readDriveOAuthPending() {
  try {
    const store = storage();
    if (!store) return null;
    const raw = store.getItem(DRIVE_OAUTH_PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      clearDriveOAuthPending();
      return null;
    }
    const startedAt = Number(parsed.startedAt);
    if (!Number.isFinite(startedAt) || Date.now() - startedAt > DRIVE_OAUTH_PENDING_TTL_MS) {
      clearDriveOAuthPending();
      return null;
    }
    return {
      returnView: String(parsed.returnView || "overview"),
      startedAt,
      origin: String(parsed.origin || ""),
    };
  } catch {
    return null;
  }
}

export function hasPendingDriveOAuth() {
  return Boolean(readDriveOAuthPending());
}

export function clearDriveOAuthPending() {
  try {
    const store = storage();
    if (!store) return;
    store.removeItem(DRIVE_OAUTH_PENDING_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function isDriveOAuthCallback({ pathname = "/", search = "", hasPending = false } = {}) {
  if (normalizePathname(pathname) === "/reset-password") return false;
  const query = paramsFrom(search);
  const code = query.get("code");
  const error = query.get("error");
  if (!code && !error) return false;
  const scope = String(query.get("scope") || "");
  const state = String(query.get("state") || "");
  const type = String(query.get("type") || "").toLowerCase();
  if (scope.includes("googleapis.com/auth/drive") || scope.includes("googleapis.com/auth/userinfo")) {
    return true;
  }
  if (hasPending) return true;
  return Boolean(state) && type !== "recovery";
}

export function parseDriveOAuthCallback({ search } = {}) {
  const query = paramsFrom(search);
  return {
    code: query.get("code") || "",
    error: query.get("error") || "",
    errorDescription: query.get("error_description") || "",
    state: query.get("state") || "",
    scope: query.get("scope") || "",
  };
}

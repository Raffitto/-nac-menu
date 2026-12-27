/** Deployment platform mode — public guest menu vs internal NAC OS admin site. */

import { readRecoveryCallback } from "./passwordRecovery";
import { hasPendingDriveOAuth, isDriveOAuthCallback } from "./driveOAuthCallback";

export const PLATFORM_MODES = {
  PUBLIC: "public",
  ADMIN: "admin",
};

/**
 * Normalize REACT_APP_PLATFORM_MODE. Missing, empty, or invalid values → public.
 */
export function normalizePlatformMode(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value === PLATFORM_MODES.ADMIN) return PLATFORM_MODES.ADMIN;
  return PLATFORM_MODES.PUBLIC;
}

export function getPlatformMode() {
  return normalizePlatformMode(process.env.REACT_APP_PLATFORM_MODE);
}

export function isAdminPlatformMode() {
  return getPlatformMode() === PLATFORM_MODES.ADMIN;
}

export function isPublicPlatformMode() {
  return !isAdminPlatformMode();
}

function isRecoveryCallback(location) {
  const callback = readRecoveryCallback(location);
  return callback.isRecovery || callback.expired;
}

function isDriveOAuthRootCallback({ pathname, search }) {
  return isDriveOAuthCallback({
    pathname,
    search,
    hasPending: hasPendingDriveOAuth(),
  });
}

/**
 * Resolve which root experience to mount. Special routes take priority over platform mode.
 * Review QR detection is unchanged — callers pass the same flag as index.js.
 */
export function resolveRootAppKind({
  pathname = "/",
  search = "",
  hash = "",
  isReviewQr = false,
  platformMode = getPlatformMode(),
} = {}) {
  const path = String(pathname || "/").replace(/\/$/, "") || "/";

  if (path !== "/reset-password" && isDriveOAuthRootCallback({ pathname: path, search })) {
    return "admin";
  }
  if (path === "/reset-password" || isRecoveryCallback({ pathname: path, search, hash })) return "reset-password";
  if (path === "/leaderboard") return "leaderboard";
  if (isReviewQr) return "review";
  if (path === "/inventory") return "inventory";
  if (normalizePlatformMode(platformMode) === PLATFORM_MODES.ADMIN) return "admin";
  if (/^\/hettin(?:\/|$)/i.test(path)) return "branch-unavailable";
  return "public-menu";
}

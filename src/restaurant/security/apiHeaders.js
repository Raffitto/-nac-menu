/** Response headers for the local restaurant API. The browser origin is allow-listed by the caller. */

export const LOCAL_BROWSER_ORIGIN = "http://127.0.0.1:4196";

export function apiSecurityHeaders(origin) {
  return {
    "content-type": "application/json",
    "access-control-allow-origin": origin || LOCAL_BROWSER_ORIGIN,
    "access-control-allow-headers": "authorization, content-type, x-nac-branch",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    vary: "origin",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "x-frame-options": "DENY",
  };
}

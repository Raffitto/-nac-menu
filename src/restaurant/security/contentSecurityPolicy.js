/**
 * Report-only policy for the one shell that serves the admin app,
 * the restaurant service screen, and the guest menu.
 * Enforcement waits until a report-only pass shows no broken pages.
 */

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self' http://127.0.0.1:4197 http://localhost:4197 https://*.supabase.co wss://*.supabase.co https://places.googleapis.com https://maps.googleapis.com",
].join("; ");

export function enforcedDevContentSecurityPolicy() {
  // Vite's React refresh preamble is an inline module. Production stays report-only and does not allow it.
  return CONTENT_SECURITY_POLICY
    .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
    .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
    .replace(
      "connect-src 'self'",
      "connect-src 'self' ws://127.0.0.1:4196 ws://localhost:4196",
    );
}

/** Production enforcement candidate. It is not installed in netlify.toml. */
export const PRODUCTION_ENFORCED_POLICY = CONTENT_SECURITY_POLICY;

export function contentSecurityPolicyHeader() {
  return {
    "Content-Security-Policy-Report-Only": CONTENT_SECURITY_POLICY,
  };
}

export function policyAllowsUnsafeEval(policy = CONTENT_SECURITY_POLICY) {
  return /unsafe-eval/.test(policy);
}

export function policyAllowsUnsafeInline(policy = CONTENT_SECURITY_POLICY) {
  return /unsafe-inline/.test(policy);
}

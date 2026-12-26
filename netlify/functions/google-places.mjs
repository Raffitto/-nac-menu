/**
 * Authenticated, rate-limited server-side proxy for Google Places API (New).
 * Used strictly by the management dashboard's Google Places metrics.
 * Never exposes GOOGLE_PLACES_API_KEY to browser bundles or responses.
 */

const PLACES_BASE = "https://places.googleapis.com/v1/places";
const FIELD_MASK = "displayName,rating,userRatingCount";
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 30;
const AUTH_TIMEOUT_MS = 5000;
const UPSTREAM_TIMEOUT_MS = 8000;

/** @type {Map<string, { count: number, resetAt: number }>} */
const rateLimitStore = new Map();

export function resetRateLimitStore() {
  rateLimitStore.clear();
}

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "").trim();
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

function clientIp(request) {
  const forwarded = request.headers.get("x-nf-client-connection-ip")
    || request.headers.get("x-forwarded-for")
    || "";
  return forwarded.split(",")[0].trim() || "unknown";
}

function checkRateLimit(key, now = Date.now()) {
  if (rateLimitStore.size > 2000) {
    for (const [k, entry] of rateLimitStore.entries()) {
      if (entry.resetAt <= now) rateLimitStore.delete(k);
    }
  }
  const existing = rateLimitStore.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1, retryAfterSec: 0 };
  }
  if (existing.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  existing.count += 1;
  return { allowed: true, remaining: RATE_LIMIT_MAX - existing.count, retryAfterSec: 0 };
}

async function verifyBearerToken(token, fetchImpl = fetch) {
  if (!token || String(token).split(".").length < 3) {
    return { ok: false, reason: "invalid_token" };
  }
  const supabaseUrl = (setting("SUPABASE_URL") || setting("REACT_APP_SUPABASE_URL")).replace(/\/$/, "");
  const anonKey = setting("SUPABASE_ANON_KEY") || setting("REACT_APP_SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return { ok: false, reason: "auth_unconfigured" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${token}`,
        apikey: anonKey,
      },
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: "unauthorized" };
    const user = await res.json().catch(() => null);
    const id = String(user?.id || "").trim();
    const email = String(user?.email || "").trim().toLowerCase();
    if (!id && !email) return { ok: false, reason: "unauthorized" };
    return { ok: true, userId: id || email };
  } catch {
    return { ok: false, reason: "auth_check_failed" };
  } finally {
    clearTimeout(timer);
  }
}

export default async function googlePlaces(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  }
  if (request.method !== "GET") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405, { allow: "GET, OPTIONS" });
  }

  const authHeader = request.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  const verified = await verifyBearerToken(token);
  if (!verified.ok) {
    if (verified.reason === "auth_unconfigured") {
      return jsonResponse(
        {
          ok: false,
          unavailable: true,
          reason: "auth_unconfigured",
          message: "Google Places live metrics are currently unavailable.",
        },
        503,
      );
    }
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  const rateKey = `user:${verified.userId || clientIp(request)}`;
  const rl = checkRateLimit(rateKey);
  if (!rl.allowed) {
    return jsonResponse(
      {
        ok: false,
        unavailable: true,
        error: "rate_limited",
        reason: "rate_limited",
        retryAfterSec: rl.retryAfterSec,
      },
      429,
      { "retry-after": String(rl.retryAfterSec) },
    );
  }

  const apiKey = setting("GOOGLE_PLACES_API_KEY");
  if (!apiKey) {
    return jsonResponse(
      {
        ok: false,
        unavailable: true,
        reason: "google_places_unconfigured",
        message: "Google Places live metrics are currently unavailable.",
      },
      503,
    );
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return jsonResponse({ ok: false, error: "invalid_request" }, 400);
  }

  const action = (url.searchParams.get("action") || "details").trim().toLowerCase();
  if (action !== "details") {
    return jsonResponse({ ok: false, error: "unsupported_action" }, 400);
  }

  const placeId = (url.searchParams.get("placeId") || "").trim();
  if (!PLACE_ID_RE.test(placeId)) {
    return jsonResponse({ ok: false, error: "invalid_place_id" }, 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(`${PLACES_BASE}/${encodeURIComponent(placeId)}`, {
      method: "GET",
      headers: {
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      signal: controller.signal,
    });

    if (!upstream.ok) {
      return jsonResponse(
        {
          ok: false,
          unavailable: true,
          reason: "upstream_unavailable",
          message: "Google Places live metrics are currently unavailable.",
        },
        502,
      );
    }

    const json = await upstream.json();
    return jsonResponse(
      {
        ok: true,
        unavailable: false,
        placeId,
        rating: typeof json?.rating === "number" ? json.rating : null,
        totalReviews: typeof json?.userRatingCount === "number" ? json.userRatingCount : null,
        displayName: json?.displayName?.text || null,
      },
      200,
    );
  } catch {
    return jsonResponse(
      {
        ok: false,
        unavailable: true,
        reason: "upstream_unavailable",
        message: "Google Places live metrics are currently unavailable.",
      },
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Google Places API (New) — public place details only (rating, review count, name).
 * Routed through the authenticated server-side Netlify Function so no Google API key
 * is ever bundled into browser assets.
 */

import {
  BRANCH_GOOGLE_PLACE_IDS,
  GOOGLE_PLACE_BRANCHES,
} from "../config/googleBranchPlaces";
import { supabase } from "../../lib/supabase";

const PROXY_ENDPOINT = "/.netlify/functions/google-places";
const CACHE_MS = 15 * 60 * 1000;
const UNAVAILABLE_CACHE_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

/** @type {Map<string, { at: number, ttl: number, data: object }>} */
const cache = new Map();

export function clearGooglePlacesCache() {
  cache.clear();
}

function emptyMetrics(placeId, error = null) {
  return {
    placeId: placeId || null,
    rating: null,
    totalReviews: null,
    displayName: null,
    unavailable: true,
    error,
  };
}

async function getAccessToken() {
  if (!supabase?.auth?.getSession) return "";
  try {
    const { data } = await supabase.auth.getSession();
    return String(data?.session?.access_token || "").trim();
  } catch {
    return "";
  }
}

/**
 * @param {string} placeId
 * @returns {Promise<{ placeId: string|null, rating: number|null, totalReviews: number|null, displayName: string|null, unavailable?: boolean, error?: string|null }>}
 */
export async function getGooglePlaceMetrics(placeId) {
  const id = String(placeId || "").trim();
  if (!id) return emptyMetrics(null, "missing_place_id");

  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < hit.ttl) {
    return hit.data;
  }

  const token = await getAccessToken();
  if (!token) {
    return emptyMetrics(id, "auth_required");
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let res;
    try {
      const qs = new URLSearchParams({ action: "details", placeId: id });
      res = await fetch(`${PROXY_ENDPOINT}?${qs.toString()}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const json = await res.json().catch(() => null);

    if (res.status === 503 || json?.unavailable) {
      const reason = json?.reason || "google_places_unconfigured";
      const data = emptyMetrics(id, reason);
      cache.set(id, { at: Date.now(), ttl: UNAVAILABLE_CACHE_MS, data });
      return data;
    }

    if (res.status === 401) {
      return emptyMetrics(id, "auth_required");
    }

    if (res.status === 429) {
      const data = emptyMetrics(id, "rate_limited");
      cache.set(id, { at: Date.now(), ttl: 60 * 1000, data });
      return data;
    }

    if (!res.ok || !json?.ok) {
      console.warn("[googlePlaces] proxy fetch failed", res.status);
      const data = emptyMetrics(id, "fetch_failed");
      cache.set(id, { at: Date.now(), ttl: UNAVAILABLE_CACHE_MS, data });
      return data;
    }

    const data = {
      placeId: id,
      rating: typeof json.rating === "number" ? json.rating : null,
      totalReviews:
        typeof json.totalReviews === "number" ? json.totalReviews : null,
      displayName: json.displayName || null,
      unavailable: false,
      error: null,
    };
    cache.set(id, { at: Date.now(), ttl: CACHE_MS, data });
    return data;
  } catch (err) {
    console.warn("[googlePlaces] network error", err?.message || err);
    const data = emptyMetrics(id, "network");
    cache.set(id, { at: Date.now(), ttl: UNAVAILABLE_CACHE_MS, data });
    return data;
  }
}

/**
 * Fetch Google reputation for one or all branches.
 * @param {string|null} branchId — if set, only that branch; else all configured branches
 * @returns {Promise<Record<string, object>>}
 */
export async function fetchBranchGooglePlaceMetrics(branchId = null) {
  const target = branchId
    ? String(branchId).toLowerCase()
    : null;

  const pairs = GOOGLE_PLACE_BRANCHES.filter((b) =>
    target ? b === target : Boolean(BRANCH_GOOGLE_PLACE_IDS[b]),
  ).map((b) => [b, BRANCH_GOOGLE_PLACE_IDS[b]]);

  const entries = await Promise.all(
    pairs.map(async ([branch, placeId]) => {
      const metrics = await getGooglePlaceMetrics(placeId);
      return [branch, metrics];
    }),
  );

  return Object.fromEntries(entries);
}

export function formatGoogleReviewCount(count) {
  if (count == null || !Number.isFinite(count)) return "—";
  return `${Math.round(count).toLocaleString("en-US")} reviews`;
}

export function formatGoogleRating(rating) {
  if (rating == null || !Number.isFinite(rating)) return null;
  return rating.toFixed(1);
}

/** Batch fetch for competitor place IDs (deduped). */
export async function fetchPlaceMetricsBatch(placeIds = []) {
  const unique = [...new Set(placeIds.filter(Boolean))];
  const entries = await Promise.all(
    unique.map(async (id) => [id, await getGooglePlaceMetrics(id)]),
  );
  return Object.fromEntries(entries);
}

/**
 * Branches dashboard only: read the latest stored Maps snapshot and independently
 * try the live Places proxy. Never write snapshots here or query an unpermitted
 * branch. Keep the rating and count from the same source/date.
 */
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import { GOOGLE_PLACE_BRANCHES } from "../config/googleBranchPlaces";
import { fetchBranchGooglePlaceMetrics } from "./googlePlacesService";
import { queryDeadline } from "./queryDeadline";

export function reputationBranchIds(allowedIds = []) {
  return GOOGLE_PLACE_BRANCHES.filter((id) => allowedIds.includes(id));
}

function finite(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function validRating(value) {
  const n = finite(value);
  return n != null && n >= 1 && n <= 5 ? n : null;
}

function validReviewCount(value) {
  const n = finite(value);
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}

export function snapshotReputation(row, branchId) {
  if (row?.branch_id !== branchId || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.snapshot_date))) return null;
  const rating = validRating(row.rating);
  if (rating == null) return null;
  return {
    rating,
    totalReviews: validReviewCount(row.review_count),
    fromSnapshot: true,
    lastUpdated: row.snapshot_date,
  };
}

export function selectBranchReputation(snapshot, live) {
  const rating = validRating(live?.rating);
  if (rating != null && !live?.unavailable && !live?.error) {
    return {
      ...live,
      rating,
      totalReviews: validReviewCount(live.totalReviews),
      fromSnapshot: false,
    };
  }
  return snapshot || (live ? { ...live, rating: null, totalReviews: null, unavailable: true } : null);
}

/** One latest valid stored rating per explicit branch; no unbounded table scan. */
export async function fetchLatestBranchReputation(branchId, client = supabase) {
  if (!reputationBranchIds([branchId]).length || !client || (client === supabase && !isSupabaseConfigured())) return null;
  try {
    const res = await queryDeadline(() => client
      .from("google_review_snapshots")
      .select("branch_id,rating,review_count,snapshot_date")
      .eq("branch_id", branchId)
      .not("rating", "is", null)
      .order("snapshot_date", { ascending: false })
      .limit(1), 3500);
    if (res?.error) return null;
    return snapshotReputation(res?.data?.[0], branchId);
  } catch {
    return null;
  }
}

export async function fetchLiveBranchReputation(branchId) {
  if (!reputationBranchIds([branchId]).length) return null;
  try {
    const byBranch = await queryDeadline(() => fetchBranchGooglePlaceMetrics(branchId), 10000);
    return byBranch?.[branchId] || null;
  } catch {
    return { rating: null, totalReviews: null, unavailable: true, error: "timed_out" };
  }
}

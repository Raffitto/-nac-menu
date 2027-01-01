import React, { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { upsertTodayGoogleReviewSnapshots } from "../utils/googleReviewSnapshotHistory";
import { reputationBranchIds } from "../services/branchReputationService";
import useBranchReputation from "../hooks/useBranchReputation";

const GooglePlacesContext = createContext(null);

/** Public reputation is explicitly scoped; empty scope never means every branch. */
export function GooglePlacesProvider({ children, enabled = true, branchIds = [] }) {
  const scopeIds = reputationBranchIds(enabled && Array.isArray(branchIds) ? branchIds : []);
  const { key, byBranch, loadingByBranch } = useBranchReputation(scopeIds);
  const loading = scopeIds.some((id) => loadingByBranch[id]);
  const error = !loading && scopeIds.length > 0 && scopeIds.every((id) => byBranch[id]?.rating == null)
    ? scopeIds.every((id) => byBranch[id]?.error === "google_places_unconfigured") ? "google_places_unconfigured" : "unavailable"
    : null;
  const lastCapture = useRef("");
  // Preserve the existing daily capture behavior, but only for valid live
  // results in the current authorized scope. Never re-save a stored fallback.
  useEffect(() => {
    if (!key || loading) return;
    const live = Object.fromEntries(scopeIds.flatMap((id) => {
      const metrics = byBranch[id];
      return metrics?.fromSnapshot === false && Number.isFinite(metrics.rating) && Number.isFinite(metrics.totalReviews)
        ? [[id, metrics]] : [];
    }));
    const fingerprint = Object.entries(live).map(([id, m]) => `${id}:${m.rating}:${m.totalReviews}`).join("|");
    if (!fingerprint || fingerprint === lastCapture.current) return;
    lastCapture.current = fingerprint;
    upsertTodayGoogleReviewSnapshots(live).catch(() => {});
  }, [key, loading, byBranch]); // scopeIds are represented by key

  const value = useMemo(
    () => ({ loading, byBranch, loadingByBranch, scopeIds: key ? key.split(",") : [], error }),
    [key, loading, byBranch, loadingByBranch, error],
  );

  return <GooglePlacesContext.Provider value={value}>{children}</GooglePlacesContext.Provider>;
}

export function useGooglePlacesContext() {
  return useContext(GooglePlacesContext);
}

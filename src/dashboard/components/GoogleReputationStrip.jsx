import React from "react";
import { branchDisplayName } from "../utils/rangeState";
import { useGooglePlaceMetrics } from "../hooks/useGooglePlaceMetrics";
import GoogleReputationBadge from "./GoogleReputationBadge";

/**
 * Executive row — Google reputation for all branches.
 */
export default function GoogleReputationStrip({ title = "Google reputation (public)" }) {
  const { loading, byBranch, loadingByBranch, scopeIds = [], error } = useGooglePlaceMetrics(null);
  if (!scopeIds.length) return null;

  return (
    <section className="nac-google-rep-strip" aria-label={title}>
      <p className="nac-google-rep-strip-title">{title}</p>
      <div className="nac-google-rep-strip-grid">
        {scopeIds.map((branchId) => (
          <div key={branchId} className="nac-google-rep-strip-card">
            <span className="nac-google-rep-strip-branch">{branchDisplayName(branchId)}</span>
            <GoogleReputationBadge
              metrics={byBranch[branchId]}
              loading={Boolean(loadingByBranch?.[branchId])}
              compact
            />
          </div>
        ))}
      </div>
      {!loading && error === "google_places_unconfigured" && (
        <p className="nac-google-rep-strip-hint">Google Places live metrics are currently unavailable.</p>
      )}
    </section>
  );
}

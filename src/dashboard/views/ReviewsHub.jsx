import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Monitor } from "lucide-react";
import HubTabs from "../components/HubTabs";
import GlobalFilterBar from "../components/GlobalFilterBar";
import { REVIEWS_TABS } from "../navigation";
import LiveActivityFeed from "../reviews/LiveActivityFeed";
import EmployeePerformanceGrid from "../reviews/EmployeePerformanceGrid";
import BranchBattle from "../reviews/BranchBattle";
import ReviewPerformanceSection from "../reviews/ReviewPerformanceSection";
import SupernovaReviews from "../reviews/SupernovaReviews";
import { GooglePlacesProvider } from "../context/GooglePlacesContext";
import { useRbac } from "../context/RbacContext";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { RANGE_OPTIONS } from "../utils/rangeState";
import {
  buildReviewBranchFilterOptions,
  reviewAllowedBranchIds,
} from "../config/rbac";
import "../styles/platform-os.css";
import "../styles/reviews-hub-polish.css";

/** Summary metrics are branch + period aggregates. Event filters are for Live only. */
export function ReviewScopeFilters({ filters, branchOptions }) {
  if (!filters) return null;
  const showBranch = branchOptions.length > 1 || branchOptions[0]?.value === "all";
  return (
    <div className="nac-reviews-scope" role="group" aria-label="Review summary filters">
      <div className="nac-filter-range-group" role="group" aria-label="Review period">
        {RANGE_OPTIONS.map((range) => (
          <button key={range.id} type="button" title={range.title} aria-pressed={filters.selectedRange === range.id}
            className={"nac-filter-range-btn" + (filters.selectedRange === range.id ? " active" : "")}
            onClick={() => filters.setSelectedRange(range.id)}>{range.label}</button>
        ))}
      </div>
      {showBranch && <label className="nac-filter-pill">
        <span className="nac-filter-pill-label">Branch</span>
        <select aria-label="Branch" value={filters.branch || branchOptions[0]?.value || ""}
          onChange={(event) => filters.setBranch(event.target.value === "all" ? null : event.target.value)}>
          {branchOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
    </div>
  );
}

export default function ReviewsHub() {
  const [tab, setTab] = useState("performance");
  const rbac = useRbac();
  const filters = usePlatformFiltersOptional();
  const visibleTabs = useMemo(
    () => REVIEWS_TABS.filter((t) => rbac.canAccessReviewsTab(t.id)),
    [rbac],
  );
  const reviewBranchIds = rbac.profile?.authenticated ? reviewAllowedBranchIds(rbac.profile) : [];
  const reviewBranchOptions = rbac.profile?.authenticated ? buildReviewBranchFilterOptions(rbac.profile) : [];
  // Remount summary consumers when a branch/period/account changes, so a prior
  // mounted request cannot paint its results under a different selected scope.
  const summaryScopeKey = JSON.stringify([rbac.profile?.authenticated, rbac.profile?.email, rbac.profile?.role, rbac.profile?.assignmentPending, reviewBranchIds, filters?.branch, filters?.selectedRange]);

  useEffect(() => {
    if (!visibleTabs.length) return;
    if (!visibleTabs.some((t) => t.id === tab)) {
      setTab(visibleTabs[0].id);
    }
  }, [tab, visibleTabs]);

  const openLeaderboard = () => {
    window.open(`${window.location.origin}/leaderboard`, "_blank", "noopener,noreferrer");
  };

  return (
    <motion.div className="nac-reviews-hub" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="nac-platform-header">
        <div className="nac-reviews-hub__heading">
          <div>
            <p className="nac-platform-kicker">{tab === "supernova" ? "Supernova Reviews" : "NAC Reviews"}</p>
            <h1>Reviews</h1>
            <p className="nac-platform-sub">{tab === "supernova" ? "Supernova review QR scans from connected review sources" : "Guest feedback, Google reputation and review activity"}</p>
          </div>
          {tab !== "supernova" && (
            <button type="button" className="nac-filter-action" onClick={openLeaderboard}>
              <Monitor size={16} />
              TV Leaderboard
            </button>
          )}
        </div>
      </header>

      <HubTabs tabs={visibleTabs} active={tab} onChange={setTab} />

      {tab === "live" ? <GlobalFilterBar variant="extended" branchOptions={reviewBranchOptions} /> : tab !== "supernova" && <ReviewScopeFilters filters={filters} branchOptions={reviewBranchOptions} />}

      {tab === "supernova" ? <SupernovaReviews /> : (
        <GooglePlacesProvider branchIds={reviewBranchIds}>
          {tab === "performance" && <ReviewPerformanceSection key={summaryScopeKey} />}
          {tab === "live" && <LiveActivityFeed />}
          {tab === "team" && <EmployeePerformanceGrid key={summaryScopeKey} />}
          {tab === "branches" && <BranchBattle key={summaryScopeKey} />}
        </GooglePlacesProvider>
      )}
    </motion.div>
  );
}

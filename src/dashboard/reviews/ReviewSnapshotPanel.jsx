import { formatVisitPct } from "../utils/reviewVisitMetrics";
import React, { forwardRef } from "react";
import SnapshotShareCard from "../components/SnapshotShareCard";
import ReviewExportBar from "./ReviewExportBar";
import { REVIEW_FUNNEL_SUBTITLE, REVIEW_METRIC } from "../config/reviewMetricLabels";
import { useReviewIntelligenceData } from "../hooks/useReviewIntelligenceData";

const ReviewSnapshotPanel = forwardRef(function ReviewSnapshotPanel(
  { prefetched = null },
  snapshotRef,
) {
  const ownData = useReviewIntelligenceData({ skip: Boolean(prefetched) });
  const data = prefetched || ownData;
  // A timeout can retain the last summary in the shared hook. Never use that
  // stale payload to paint the current-period share card.
  const kpis = data?.partial || data?.loading ? null : data?.kpis;
  const filters = data?.branch != null ? { branch: data.branch, selectedRange: data.selectedRange } : null;

  const conv = kpis?.conversion_pct;
  const convAccent = conv == null ? null : conv >= 70 ? "teal" : conv >= 40 ? "gold" : "risk";

  const metrics = [
    { label: REVIEW_METRIC.cardTaps, value: String(kpis?.qr_scans ?? "Unavailable") },
    { label: REVIEW_METRIC.reviewInteractions, value: String(kpis?.reviews_generated ?? "Unavailable") },
    { label: REVIEW_METRIC.googleRedirects, value: String(kpis?.google_redirects ?? "Unavailable"), accent: "gold" },
    {
      label: REVIEW_METRIC.tapToGooglePct,
      value: formatVisitPct(conv),
      accent: convAccent,
    },
  ];

  return (
    <section className="rev-export-panel">
      <ReviewExportBar snapshotRef={snapshotRef} reviewData={data} />
      <SnapshotShareCard
        ref={snapshotRef}
        showActions={false}
        title="Review performance"
        branch={filters?.branch ?? data?.branch}
        range={filters?.selectedRange ?? data?.selectedRange ?? "7d"}
        metrics={metrics}
        highlight={
          kpis
            ? `${REVIEW_FUNNEL_SUBTITLE}. ${kpis.qr_scans ?? "Unavailable"} QR visits | ${kpis.reviews_generated ?? "Unavailable"} review interactions | ${kpis.google_redirects ?? "Unavailable"} converted visits.`
            : data?.loading
              ? "Loading review metrics..."
              : "Review metrics unavailable for the selected period (not zero activity)."
        }
        footer="NAC HOSPITALITY OS"
      />
    </section>
  );
});

export default ReviewSnapshotPanel;

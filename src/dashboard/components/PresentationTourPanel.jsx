import React, { useState } from "react";
import {
  PRESENTATION_STOPS,
  READINESS_TIERS,
  canJumpToStop,
  clampTourIndex,
} from "../../restaurant/unification/presentationTour";
import ReconciliationEvidenceDrawer from "./ReconciliationEvidenceDrawer";
import "./presentation-tour.css";

export default function PresentationTourPanel({
  stepIndex = 0,
  onSelectStep,
  onJumpToView,
  canAccessNav,
  compact = false,
  onReturnOverview,
  onDismissCompact,
}) {
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const safeIndex = clampTourIndex(stepIndex);
  const stop = PRESENTATION_STOPS[safeIndex];
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex < PRESENTATION_STOPS.length - 1;

  function goToIndex(nextIdx, autoJump = false) {
    const clamped = clampTourIndex(nextIdx);
    onSelectStep?.(clamped);
    if (autoJump) {
      const target = PRESENTATION_STOPS[clamped];
      if (target.view && canJumpToStop(target, canAccessNav)) {
        onJumpToView?.(target.view, target);
      }
    }
  }

  function handleJump(target) {
    if (!target.view || !canJumpToStop(target, canAccessNav)) return;
    onJumpToView?.(target.view, target);
    if (target.anchorSelector && typeof document !== "undefined") {
      setTimeout(() => {
        document.querySelector(target.anchorSelector)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }

  if (compact) {
    return (
      <section className="nac-tour-compact" aria-label="Presentation tour bar">
        <div className="nac-tour-compact-info">
          <span className="nac-tour-counter">Stop {stop.number} / {PRESENTATION_STOPS.length}</span>
          <strong>{stop.title}</strong>
          <span className={"nac-readiness-badge nac-readiness-badge--" + stop.readiness}>{stop.readinessLabel}</span>
        </div>
        <div className="nac-tour-controls">
          <button type="button" className="nac-tour-secondary-btn" disabled={!hasPrev} onClick={() => goToIndex(safeIndex - 1, true)}>Previous</button>
          <button type="button" className="nac-tour-primary-btn" disabled={!hasNext} onClick={() => goToIndex(safeIndex + 1, true)}>Next stop</button>
          <button type="button" className="nac-tour-secondary-btn" onClick={() => onReturnOverview?.()}>Tour overview</button>
          {onDismissCompact && <button type="button" className="nac-tour-secondary-btn" onClick={onDismissCompact}>Hide bar</button>}
        </div>
      </section>
    );
  }

  const jumpAllowed = canJumpToStop(stop, canAccessNav);

  return (
    <section className="nac-tour-shell" aria-label="Unified NAC OS presentation tour">
      <header className="nac-tour-header">
        <div>
          <p className="nac-tour-eyebrow">NAC Hospitality OS · Unified Leadership Walkthrough</p>
          <h2>Presentation Tour &amp; Demo-vs-Live Readiness</h2>
          <p className="nac-tour-subtitle">One working system across 8 operational chapters. Read-only navigation — live menu, stock, and Foodics stay untouched.</p>
        </div>
        <span className="nac-tour-counter">Stop {stop.number} of {PRESENTATION_STOPS.length}</span>
      </header>

      <nav className="nac-tour-steps" aria-label="Presentation tour chapters">
        {PRESENTATION_STOPS.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            className="nac-tour-step-btn"
            aria-current={idx === safeIndex ? "step" : undefined}
            onClick={() => goToIndex(idx, false)}
          >
            <span className="nac-tour-step-num">{item.number}</span>
            <span>{item.shortTitle}</span>
          </button>
        ))}
      </nav>

      <div className="nac-tour-stage" data-testid="nac-tour-active-stop">
        <div className="nac-tour-stage-main">
          <div className="nac-tour-stage-top">
            <h3>{stop.number}. {stop.title}</h3>
            <span className={"nac-readiness-badge nac-readiness-badge--" + stop.readiness}>{stop.readinessLabel}</span>
          </div>
          <p className="nac-tour-cue">{stop.cue}</p>
          <div className="nac-tour-controls">
            {stop.externalHref ? (
              <a
                className="nac-tour-primary-btn"
                href={stop.externalHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {stop.externalLabel}
              </a>
            ) : (
              <button
                type="button"
                className="nac-tour-primary-btn"
                disabled={!jumpAllowed}
                onClick={() => handleJump(stop)}
              >
                Open {stop.shortTitle}
              </button>
            )}
            <button type="button" className="nac-tour-secondary-btn" disabled={!hasPrev} onClick={() => goToIndex(safeIndex - 1, false)}>Previous stop</button>
            <button type="button" className="nac-tour-secondary-btn" disabled={!hasNext} onClick={() => goToIndex(safeIndex + 1, false)}>Next stop</button>
          </div>
        </div>
        <aside className="nac-tour-metric-box" aria-label="Chapter highlight">
          <span className="nac-tour-metric-value">{stop.metric}</span>
          <span className="nac-tour-metric-label">{stop.metricLabel}</span>
        </aside>
      </div>

      <section className="nac-readiness-section" aria-label="Demo versus release readiness matrix">
        <div className="nac-readiness-head">
          <h3>Demo vs. Release-Ready Matrix</h3>
          <p>Explicit boundary between live-protected modules, isolated rehearsal, and gated source reconciliation.</p>
        </div>
        <div className="nac-readiness-grid">
          {READINESS_TIERS.map((tier) => (
            <article key={tier.id} className={"nac-readiness-card nac-readiness-card--" + tier.id}>
              <div>
                <span className={"nac-readiness-badge nac-readiness-badge--" + tier.id}>{tier.badge}</span>
              </div>
              <h4>{tier.title}</h4>
              <p className="nac-readiness-summary">{tier.summary}</p>
              <ul>
                {tier.items.map((line) => <li key={line}>{line}</li>)}
              </ul>
              {tier.id === "gated-reconciliation" && (
                <div className="nac-recon-trigger-bar">
                  <span className="nac-recon-trigger-copy">
                    <strong>26 Dec Verified Audit:</strong> On-demand evidence kept off the main dashboard.
                  </span>
                  <button
                    type="button"
                    className="nac-recon-trigger-btn"
                    onClick={() => setEvidenceOpen(true)}
                  >
                    Inspect Reconciliation Evidence
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      <ReconciliationEvidenceDrawer open={evidenceOpen} onClose={() => setEvidenceOpen(false)} />
    </section>
  );
}

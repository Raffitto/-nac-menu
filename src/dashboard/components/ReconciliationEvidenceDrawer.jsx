import React, { useEffect, useState } from "react";
import {
  RECONCILIATION_EVIDENCE_META,
  RECONCILIATION_TABS,
  QUANTITY_DRIFTS,
  SEA_BASS_EXCEPTION,
  JANUARY_CARD_CANDIDATES,
  CHEESECAKE_RECOVERY,
  PRESERVED_BLOCKERS,
} from "../../restaurant/unification/reconciliationEvidence";
import "./reconciliation-evidence-drawer.css";

function toneForClassification(code) {
  if (code === "BRAND_SUPPORTS_WORKBOOK" || code === "IDENTITY_CANDIDATE_HIGH_CONFIDENCE") {
    return "amber";
  }
  if (code === "NO_LIVE_PRODUCT_MATCH" || code === "THREE_WAY_CONFLICT" || code === "SOURCE_CONFIRMED_MISSING_LIVE_BOM") {
    return "danger";
  }
  return "neutral";
}

export default function ReconciliationEvidenceDrawer({ open = false, onClose, initialTab = "drifts" }) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="nac-recon-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nac-recon-drawer-title"
      data-testid="reconciliation-evidence-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="nac-recon-panel">
        <header className="nac-recon-header">
          <div className="nac-recon-header-copy">
            <p className="nac-recon-eyebrow">Read-Only Source Reconciliation · Verified {RECONCILIATION_EVIDENCE_META.auditDate}</p>
            <h3 id="nac-recon-drawer-title">Airtable &amp; Foodics BOM Evidence</h3>
            <p className="nac-recon-subtitle">
              Three-way audit across historical workbook, live Foodics POS export, and brand Airtable recipe PDFs.
            </p>
          </div>
          <button
            type="button"
            className="nac-recon-close-btn"
            onClick={() => onClose?.()}
            aria-label="Close reconciliation evidence"
          >
            Close
          </button>
        </header>

        <div className="nac-recon-gov-bar" role="status">
          <span className="nac-recon-gov-pill">REVIEW ONLY</span>
          <span>
            approved: <strong>false</strong> · operationallyApproved: <strong>false</strong> · canonicalId: <strong>null</strong> · 0 live writes
          </span>
        </div>

        <nav className="nac-recon-tabs" role="tablist" aria-label="Reconciliation evidence sections">
          {RECONCILIATION_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={"nac-recon-tab" + (selected ? " is-active" : "")}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="nac-recon-body">
          {activeTab === "drifts" && (
            <section aria-label="Six three-way recipe quantity drifts" className="nac-recon-section">
              <p className="nac-recon-lead">
                Observed live Foodics POS BOM values are never mutated. These 6 lines classify evidence across Workbook, Live Foodics, and Brand Airtable PDFs for Khobar chef/barista verification.
              </p>
              <div className="nac-recon-card-grid">
                {QUANTITY_DRIFTS.map((item) => (
                  <article key={item.id} className="nac-recon-item-card">
                    <div className="nac-recon-item-top">
                      <div>
                        <h4>{item.productName}</h4>
                        <p className="nac-recon-meta-line">
                          Row {item.workbookRow} · {item.productSku} → {item.inventoryName} ({item.inventorySku})
                        </p>
                      </div>
                      <span className={"nac-recon-badge nac-recon-badge--" + toneForClassification(item.classification)}>
                        {item.classificationLabel}
                      </span>
                    </div>
                    <dl className="nac-recon-qty-grid">
                      <div><dt>Workbook</dt><dd>{item.workbookQty}</dd></div>
                      <div><dt>Live Foodics</dt><dd>{item.liveFoodicsQty}</dd></div>
                      <div><dt>Brand Airtable</dt><dd>{item.brandQty}</dd></div>
                    </dl>
                    <p className="nac-recon-citation">{item.brandCitation}</p>
                    <p className="nac-recon-action"><strong>Next gate:</strong> {item.nextAction}</p>
                    <p className="nac-recon-uuid-line">{item.productUuid} → {item.inventoryUuid}</p>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === "seabass" && (
            <section aria-label="Sea Bass watercress exception" className="nac-recon-section">
              <article className="nac-recon-item-card">
                <div className="nac-recon-item-top">
                  <div>
                    <h4>{SEA_BASS_EXCEPTION.productName} ({SEA_BASS_EXCEPTION.productSku}) → {SEA_BASS_EXCEPTION.missingIngredientName} ({SEA_BASS_EXCEPTION.missingIngredientSku})</h4>
                    <p className="nac-recon-meta-line">Row {SEA_BASS_EXCEPTION.workbookRow} · {SEA_BASS_EXCEPTION.priceSar} SAR · Brand confirmed: {SEA_BASS_EXCEPTION.confirmedBrandQty}</p>
                  </div>
                  <span className="nac-recon-badge nac-recon-badge--danger">{SEA_BASS_EXCEPTION.classificationLabel}</span>
                </div>
                <p className="nac-recon-citation">{SEA_BASS_EXCEPTION.brandCitation}</p>
                <div className="nac-recon-subbox">
                  <h5>Current 6 Observed Live Foodics BOM Lines</h5>
                  <ul className="nac-recon-list">
                    {SEA_BASS_EXCEPTION.currentLiveBomLines.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                </div>
                <p className="nac-recon-action"><strong>Governance rule:</strong> {SEA_BASS_EXCEPTION.governanceNote}</p>
                <p className="nac-recon-uuid-line">{SEA_BASS_EXCEPTION.productUuid} → {SEA_BASS_EXCEPTION.missingIngredientUuid}</p>
              </article>
            </section>
          )}

          {activeTab === "january" && (
            <section aria-label="Seven unmatched January menu cards" className="nac-recon-section">
              <p className="nac-recon-lead">
                {RECONCILIATION_EVIDENCE_META.branchAvailabilityNote} All 7 cards remain gated (5 high-confidence candidates, 1 strong-but-incomplete BOM, 1 no live match).
              </p>
              <div className="nac-recon-card-grid">
                {JANUARY_CARD_CANDIDATES.map((card) => (
                  <article key={card.id} className="nac-recon-item-card">
                    <div className="nac-recon-item-top">
                      <div>
                        <h4>{card.cardName}</h4>
                        <p className="nac-recon-meta-line">
                          Candidate: <strong>{card.candidateName}</strong>
                          {card.candidateSku ? ` · ${card.candidateSku}` : ""}
                          {card.priceSar !== null ? ` · ${card.priceSar} SAR` : ""}
                          {card.category ? ` · ${card.category}` : ""}
                        </p>
                      </div>
                      <span className={"nac-recon-badge nac-recon-badge--" + toneForClassification(card.classification)}>
                        {card.classificationLabel}
                      </span>
                    </div>
                    <p className="nac-recon-action">{card.finding}</p>
                    <p className="nac-recon-uuid-line">
                      {card.candidateProductId || "No native foodics_product UUID"} · Live BOM lines: {card.liveBomLineCount} · Khobar branch verified: false
                    </p>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === "cheesecake" && (
            <section aria-label="Burnt Vanilla Cheesecake batch recovery" className="nac-recon-section">
              <article className="nac-recon-item-card">
                <div className="nac-recon-item-top">
                  <div>
                    <h4>{CHEESECAKE_RECOVERY.productName} ({CHEESECAKE_RECOVERY.productSku})</h4>
                    <p className="nac-recon-meta-line">
                      {CHEESECAKE_RECOVERY.priceSar} SAR · {CHEESECAKE_RECOVERY.category} · Live Foodics BOM lines: <strong>{CHEESECAKE_RECOVERY.liveBomLines}</strong>
                    </p>
                  </div>
                  <span className="nac-recon-badge nac-recon-badge--danger">Release Blocked</span>
                </div>
                <p className="nac-recon-action"><strong>Recovered Yield:</strong> {CHEESECAKE_RECOVERY.yieldSummary}</p>
                <div className="nac-recon-two-col">
                  <div className="nac-recon-subbox">
                    <h5>Batch Cake Recipe (1 Batch)</h5>
                    <ul className="nac-recon-list">
                      {CHEESECAKE_RECOVERY.cakeBatchIngredients.map((ing) => (
                        <li key={ing.item}><span>{ing.item}</span><strong>{ing.qty}</strong></li>
                      ))}
                    </ul>
                  </div>
                  <div className="nac-recon-subbox">
                    <h5>Salted Caramel Subrecipe</h5>
                    <p className="nac-recon-meta-line">{CHEESECAKE_RECOVERY.caramelSubrecipe.rawInputTotal}</p>
                    <ul className="nac-recon-list">
                      {CHEESECAKE_RECOVERY.caramelSubrecipe.ingredients.map((ing) => (
                        <li key={ing.item}><span>{ing.item}</span><strong>{ing.qty}</strong></li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="nac-recon-subbox">
                  <h5>Verified Byte-Identical Duplicate Attachment Hashes (SHA-256)</h5>
                  <ul className="nac-recon-hash-list">
                    {CHEESECAKE_RECOVERY.duplicateAttachmentHashes.map((h) => (
                      <li key={h.label}>
                        <span>{h.label}</span>
                        <code>{h.sha256}</code>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="nac-recon-subbox nac-recon-subbox--danger">
                  <h5>Outstanding Release Blockers</h5>
                  <ul className="nac-recon-list">
                    {CHEESECAKE_RECOVERY.releaseBlockers.map((b) => <li key={b}>{b}</li>)}
                  </ul>
                </div>
                <p className="nac-recon-uuid-line">{CHEESECAKE_RECOVERY.productUuid}</p>
              </article>
            </section>
          )}

          {activeTab === "blockers" && (
            <section aria-label="Preserved operational blockers" className="nac-recon-section">
              <p className="nac-recon-lead">
                All previously recorded blockers outside the targeted 26 Dec Airtable check remain strictly intact and dormant.
              </p>
              <div className="nac-recon-blocker-grid">
                {PRESERVED_BLOCKERS.map((b) => (
                  <article key={b.id} className="nac-recon-blocker-card">
                    <span className="nac-recon-blocker-count">{b.count}</span>
                    <h4>{b.title}</h4>
                    <p>{b.detail}</p>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

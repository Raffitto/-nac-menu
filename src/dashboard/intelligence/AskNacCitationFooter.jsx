import React, { useState } from "react";
import { buildAskNacProvenance } from "../../intelligence/askNac/askNacProvenance";

export default function AskNacCitationFooter({ response, filters = {} }) {
  const [open, setOpen] = useState(false);
  if (!response) return null;

  const sources = response.sources || [];
  const vaultSources = response.vaultSources || [];
  // The selected default filter is context, not evidence of the branch that
  // actually answered an explicit or follow-up question.
  const returnedBranch = response.branchLabel || response.branch || response.dataConfidence?.branch || null;
  const provenance = buildAskNacProvenance(response, { ...filters, branch: returnedBranch });
  const branch = provenance.branch;
  const period = provenance.dateWindow;
  const freshness = provenance.freshness;

  return (
    <footer className="nac-ask-nac-citation" data-testid="ask-nac-citation-footer">
      <div className="nac-ask-nac-provenance" data-testid="ask-nac-provenance">
        <span className={"nac-ask-nac-class-badge is-" + provenance.classification.toLowerCase()} data-testid="ask-nac-classification">
          {provenance.classification}
        </span>
        <span data-testid="ask-nac-provenance-branch">Branch: {branch}</span>
        <span data-testid="ask-nac-provenance-window">Window: {period}</span>
        <span data-testid="ask-nac-provenance-freshness">Freshness: {freshness}</span>
      </div>
      {sources.length ? (
        <div className="nac-ask-nac-sources">
          <span>Sources:</span>
          {sources.map((source) => (
            <span key={source.name} className="nac-ask-nac-source-chip" title={source.detail}>
              {source.name}
            </span>
          ))}
        </div>
      ) : null}
      {vaultSources.length ? (
        <div className="nac-ask-nac-sources nac-ask-nac-vault-sources">
          <span>Vault files:</span>
          {vaultSources.map((source) => (
            <span key={source.fileId || source.title} className="nac-ask-nac-source-chip nac-ask-nac-vault-chip">
              {source.title}
            </span>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        className="nac-ask-nac-citation__toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Sources & freshness
      </button>
      {open ? (
        <div className="nac-ask-nac-citation__body">
          <p>Classification: {provenance.classification}</p>
          <p>Branch: {branch}</p>
          <p>Period: {period}</p>
          <p>Freshness: {freshness}</p>
          {sources.length ? (
            <ul>
              {sources.map((source) => (
                <li key={source.name}>{source.name}{source.detail ? " · " + source.detail : ""}</li>
              ))}
            </ul>
          ) : (
            <p>No authorized source citation was returned.</p>
          )}
        </div>
      ) : null}
    </footer>
  );
}

import React, { useState } from "react";

export default function AskNacCitationFooter({ response, filters = {} }) {
  const [open, setOpen] = useState(false);
  if (!response) return null;

  const sources = response.sources || [];
  const vaultSources = response.vaultSources || [];
  const freshness =
    response.coverageContract?.spokenLabel
    || response.coverageContract?.coverageStatus
    || response.dataConfidence?.freshness
    || null;
  const branch = filters.branch || response.branch || null;
  const period = response.coverageContract?.availablePeriod || response.periodLabel || null;

  if (!sources.length && !vaultSources.length && !freshness && !branch && !period) return null;

  return (
    <footer className="nac-ask-nac-citation" data-testid="ask-nac-citation-footer">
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
          {branch ? <p>Branch: {branch}</p> : null}
          {period ? <p>Period: {period}</p> : null}
          {freshness ? <p>Freshness: {freshness}</p> : <p>Freshness: Unavailable</p>}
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

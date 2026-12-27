import React from "react";
import { DATA_STATE_LABELS, classifyDataState } from "../services/dataStateTaxonomy";

export default function DataStateBadge({
  value,
  available = true,
  failed = false,
  stale = false,
  partial = false,
  unreconciled = false,
  lastUpdated = null,
  state = null,
  label = null,
}) {
  const classified = state
    ? { state, label: label || DATA_STATE_LABELS[state] || state, lastUpdated }
    : classifyDataState({ value, available, failed, stale, partial, unreconciled, lastUpdated });

  return (
    <span
      className={"nac-data-state nac-data-state--" + classified.state}
      data-testid={"data-state-" + classified.state}
      title={classified.lastUpdated ? "Last updated " + classified.lastUpdated : classified.label}
    >
      {classified.label}
    </span>
  );
}

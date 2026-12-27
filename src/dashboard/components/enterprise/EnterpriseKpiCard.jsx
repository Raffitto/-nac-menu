import React from "react";
import DataStateBadge from "../DataStateBadge";
import { classifyDataState, formatDataStateValue } from "../../services/dataStateTaxonomy";

export default function EnterpriseKpiCard({
  label,
  value,
  formatter,
  displayValue = null,
  delta = null,
  meta = null,
  available = true,
  failed = false,
  stale = false,
  partial = false,
  unreconciled = false,
  lastUpdated = null,
  onClick,
  testId,
}) {
  const classified = classifyDataState({
    value,
    available,
    failed,
    stale,
    partial,
    unreconciled,
    lastUpdated,
  });
  const display = displayValue != null && classified.state !== "unavailable"
    ? displayValue
    : formatDataStateValue(classified, formatter);
  const interactive = typeof onClick === "function";
  const Tag = interactive ? "button" : "article";

  return (
    <Tag
      type={interactive ? "button" : undefined}
      className={"nac-ent-kpi" + (interactive ? " is-drillable" : "")}
      onClick={onClick}
      data-testid={testId}
    >
      <span className="nac-ent-kpi-label">{label}</span>
      <span className={"nac-ent-kpi-value" + (classified.state === "unavailable" ? " is-unavailable" : "")}>
        {display}
      </span>
      <span className="nac-ent-kpi-meta">
        <DataStateBadge
          value={value}
          available={available}
          failed={failed}
          stale={stale}
          unreconciled={unreconciled}
          lastUpdated={lastUpdated}
          state={classified.state}
          label={classified.label}
        />
        {delta}
        {meta}
        {interactive ? <span className="nac-ent-kpi-drill">Open</span> : null}
      </span>
    </Tag>
  );
}

import React from "react";
import { sourceHealthTone } from "../../services/sourceHealthModel";

export default function EnterpriseStatusPill({ label, onClick, testId = "source-health-pill" }) {
  const tone = sourceHealthTone(label);
  const Tag = typeof onClick === "function" ? "button" : "span";
  return (
    <Tag
      type={Tag === "button" ? "button" : undefined}
      className={"nac-ent-status-pill is-" + tone}
      onClick={onClick}
      data-testid={testId}
      aria-haspopup={Tag === "button" ? "dialog" : undefined}
    >
      <span className="nac-ent-status-pill__dot" aria-hidden="true" />
      {label}
    </Tag>
  );
}

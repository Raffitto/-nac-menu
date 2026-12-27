import React from "react";

export default function EnterpriseSkeleton({ rows = 3, label = "Loading" }) {
  return (
    <div className="nac-ent-skeleton" data-testid="enterprise-skeleton" role="status" aria-live="polite" aria-label={label}>
      <span className="nac-ent-skeleton__sr">{label}</span>
      {Array.from({ length: rows }).map((_, index) => (
        <span key={index} className="nac-ent-skeleton__bar" />
      ))}
    </div>
  );
}

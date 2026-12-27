import React from "react";
import { SALES_BASIS } from "../services/canonicalSalesBasis";

export default function SalesBasisPills({ compact = false }) {
  return (
    <div className={"nac-basis-pills" + (compact ? " is-compact" : "")} data-testid="sales-basis-pills">
      <span className="nac-basis-pill is-primary">{SALES_BASIS.primaryLabel}</span>
      <span className="nac-basis-pill">{SALES_BASIS.grossLabel}</span>
      <span className="nac-basis-pill">{SALES_BASIS.vatLabel}</span>
    </div>
  );
}

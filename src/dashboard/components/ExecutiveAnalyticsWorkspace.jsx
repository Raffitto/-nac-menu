import React from "react";
import { useLiveCommercialData } from "../hooks/useLiveCommercialData";
import {
  UNAVAILABLE_LABEL,
  formatCountMetric,
  formatSarMetric,
} from "../services/liveCommercialDataService";
import DataStateBadge from "./DataStateBadge";
import SalesBasisPills from "./SalesBasisPills";

export default function ExecutiveAnalyticsWorkspace({ branchId = "khobar" }) {
  const { snapshot, loading, error, reload } = useLiveCommercialData({ branchId, days: 14, enabled: true });
  const orders = snapshot?.orders;

  return (
    <section className="nac-exec-panel nac-intel-exec" data-testid="intelligence-executive-workspace" aria-label="Executive analytics workspace">
      <div className="nac-exec-panel-head">
        <div>
          <p className="nac-exec-kicker">Connected analytics</p>
          <h3 className="nac-exec-panel-title">Commercial, menu, reviews, and knowledge</h3>
          <SalesBasisPills compact />
        </div>
        <DataStateBadge
          value={orders?.netSales}
          available={orders?.status === "live"}
          lastUpdated={orders?.latestDate}
        />
      </div>
      {error ? <p role="alert">{error} <button type="button" onClick={reload}>Retry</button></p> : null}
      {loading && !snapshot ? <p role="status" className="nac-exec-panel-sub">Loading connected sources…</p> : <>
      <div className="nac-exec-kpi-grid">
        <article className="nac-exec-kpi-card">
          <span className="nac-exec-kpi-label">Ex-VAT Net Sales</span>
          <div className="nac-exec-kpi-value">{formatSarMetric(orders?.netSales, { decimals: 2 })}</div>
          <div className="nac-exec-kpi-meta">Gross {formatSarMetric(orders?.grossSales, { decimals: 2 })}</div>
        </article>
        <article className="nac-exec-kpi-card">
          <span className="nac-exec-kpi-label">Completed orders / covers</span>
          <div className="nac-exec-kpi-value">
            {formatCountMetric(orders?.orderCount)} / {formatCountMetric(orders?.covers)}
          </div>
        </article>
        <article className="nac-exec-kpi-card">
          <span className="nac-exec-kpi-label">Menu engineering leader</span>
          <div className="nac-exec-kpi-value">
            {snapshot?.menuEngineering?.topItems?.[0]?.label || UNAVAILABLE_LABEL}
          </div>
        </article>
        <article className="nac-exec-kpi-card">
          <span className="nac-exec-kpi-label">Google snapshot rating</span>
          <div className="nac-exec-kpi-value">
            {snapshot?.googleSnapshots?.rating == null
              ? UNAVAILABLE_LABEL
              : Number(snapshot.googleSnapshots.rating).toFixed(2)}
          </div>
        </article>
      </div>
      {orders?.weekdayBreakdown?.length ? (
        <table className="nac-prem-table">
          <thead>
            <tr>
              <th>Weekday</th>
              <th className="num">Ex-VAT Net</th>
              <th className="num">Orders</th>
            </tr>
          </thead>
          <tbody>
            {orders.weekdayBreakdown.map((row) => (
              <tr key={row.weekday}>
                <td>{row.weekday}</td>
                <td className="num">{formatSarMetric(row.exVatNetSales, { decimals: 2 })}</td>
                <td className="num">{formatCountMetric(row.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="nac-exec-panel-sub">Weekday ranking: {UNAVAILABLE_LABEL}</p>
      )}
      </>}
    </section>
  );
}

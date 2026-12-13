import React, { useState } from "react";
import { restaurantApiBase } from "../devApi/endpoint";

async function post(body, token) {
  try {
    const response = await fetch(`${restaurantApiBase()}/connected/intelligence`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body || {}),
    });
    return await response.json();
  } catch {
    return { ok: false, reason: "offline" };
  }
}

function money(minor) {
  if (!Number.isInteger(minor)) return null;
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const halalas = String(absolute % 100).padStart(2, "0");
  const riyals = Math.floor(absolute / 100);
  return `${sign}${riyals}.${halalas} SAR`;
}

function figure(minor, status) {
  return money(minor) || status || "not recorded";
}

function AmountBars({ rows, labelKey }) {
  if (!rows?.length) return <p>No recorded payment amounts in this group.</p>;
  const max = rows.reduce((highest, row) => Math.max(highest, Number.isInteger(row.amountMinor) ? row.amountMinor : 0), 0);
  return rows.map((row) => {
    const width = max > 0 && Number.isInteger(row.amountMinor) ? Math.round((row.amountMinor / max) * 100) : 0;
    return (
      <p key={row[labelKey]}>
        {row[labelKey]}
        <span aria-hidden="true" style={{ display: "block", height: 8, background: "#2c3944", margin: "4px 0" }}>
          <span style={{ display: "block", height: 8, width: `${width}%`, background: "#c4a574" }} />
        </span>
        {figure(row.amountMinor, "amount missing")} · {row.count} payments
      </p>
    );
  });
}

export default function CommercialWorkspace({ token }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [day, setDay] = useState("");
  const [report, setReport] = useState(null);

  async function load() {
    setReport(await post({
      action: "commercialIntelligence",
      from,
      to,
      servicePeriodId: periodId || null,
      day: day || null,
    }, token));
  }

  const synthetic = report?.source === "synthetic_fixture" || report?.fixtureLabel === "synthetic_fixture";
  const periods = report?.servicePeriod?.active || [];

  return (
    <article className="staff-card" aria-label="Commercial intelligence">
      <h2>Commercial intelligence</h2>
      {synthetic ? (
        <p role="status">Synthetic fixture. This is not the live restaurant.</p>
      ) : (
        <p>These figures come from this branch&apos;s recorded rows. Collected payments are not recognized revenue.</p>
      )}
      <label>From <input aria-label="Revenue from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>To <input aria-label="Revenue to" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label>Service period
        <select aria-label="Service period" value={periodId} onChange={(event) => setPeriodId(event.target.value)}>
          <option value="">All recorded times</option>
          {periods.map((period) => (
            <option key={period.id} value={period.id}>{period.name} {period.startsAt}-{period.endsAt}</option>
          ))}
        </select>
      </label>
      <label>Drill-down day <input aria-label="Drill-down day" type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label>
      <button type="button" onClick={load}>Show commercial intelligence</button>
      {report && !report.ok && <p role="status">{report.reason || "Not available"}</p>}
      {report?.ok && (
        <div>
          <p>{synthetic ? "Fixture label synthetic_fixture." : `Source ${report.source}.`} Branch {report.branchId || "not recorded"}. Period {report.periodLabel}.</p>
          <p>{report.collectedLabel}. Collected {figure(report.collectedMinor, report.collectedStatus)}. Recognized revenue is not calculated.</p>
          <p>Item sales {figure(report.itemSalesMinor, report.itemSalesStatus)}. {report.itemSalesMinor == null ? "A missing line amount keeps the item total blank." : "Recorded item lines are not recognized revenue."}</p>
          <p>Food cost {report.profitability}. {report.profitabilityDefinition}</p>
          <h3>Hourly collections</h3>
          <p>{report.hours.definition}</p>
          <AmountBars rows={report.hours.rows} labelKey="hour" />
          <h3>Daily collections</h3>
          <p>{report.days.definition}</p>
          <AmountBars rows={report.days.rows} labelKey="day" />
          <h3>Service period</h3>
          <p>{report.servicePeriod.definition}</p>
          <p>Service period {report.servicePeriod.status}. {report.servicePeriod.applied ? report.servicePeriod.name : "No meal period was invented."}</p>
          <h3>Average check</h3>
          <p>{report.averageCheck.definition}</p>
          <p>Average check {figure(report.averageCheck.averageCheckMinor, report.averageCheck.status)}. Checks {report.averageCheck.checkCount == null ? "not recorded" : report.averageCheck.checkCount}.</p>
          <h3>Spend per guest</h3>
          <p>{report.spendPerGuest.definition}</p>
          <p>Spend per guest {figure(report.spendPerGuest.spendPerGuestMinor, report.spendPerGuest.status)}.</p>
          <h3>Table turnover</h3>
          <p>{report.turnover.definition}</p>
          <p>Turnover {report.turnover.averageMinutes == null ? report.turnover.status : `${report.turnover.averageMinutes} minutes`}.</p>
          <h3>Products</h3>
          <p>Sum of line_minor for lines that are not cancelled. A product with a missing amount is skipped.</p>
          {report.products.map((product) => (
            <p key={product.name}>{product.name}: {figure(product.amountMinor, product.status)} · {product.lines} lines</p>
          ))}
          {report.skippedProducts.map((product) => (
            <p key={product.name}>{product.name}: skipped · {product.reason}</p>
          ))}
          <h3>Categories</h3>
          <p>{report.categories.definition} Lines without a snapshot {report.categories.linesWithoutSnapshot}.</p>
          {report.categories.rows.map((row) => (
            <p key={row.name}>{row.name}: {figure(row.amountMinor, row.status)} · {row.lines} lines</p>
          ))}
          <h3>Channels</h3>
          <p>{report.channels.definition} Lines without a snapshot {report.channels.linesWithoutSnapshot}.</p>
          {report.channels.rows.map((row) => (
            <p key={row.name}>{row.name}: {figure(row.amountMinor, row.status)} · {row.lines} lines</p>
          ))}
          <h3>Adjustments</h3>
          <p>{report.adjustments.definition}</p>
          <p>Discounts {figure(report.adjustments.discountMinor, report.adjustments.discountStatus)}. Refunds {figure(report.adjustments.refundMinor, report.adjustments.refundStatus)}. Complimentary {figure(report.adjustments.complimentaryMinor, report.adjustments.complimentaryStatus)}. Voids {report.adjustments.voidCount == null ? report.adjustments.voidStatus : report.adjustments.voidCount}.</p>
          <h3>Outstanding</h3>
          <p>{report.outstanding.definition}</p>
          <p>Outstanding {report.outstanding.status}.</p>
          <h3>Drill-down</h3>
          <p>{report.drillDown.definition}</p>
          <p>Drill-down {report.drillDown.status}.</p>
          {report.drillDown.rows.map((row) => (
            <p key={`${row.kind}-${row.id}`}>{row.kind} {row.id}: {row.name || "payment"} · {figure(row.amountMinor, "amount missing")}</p>
          ))}
          {report.drillDown.truncated ? <p>Showing 20 rows. The rest of the ledger is not listed.</p> : null}
        </div>
      )}
    </article>
  );
}

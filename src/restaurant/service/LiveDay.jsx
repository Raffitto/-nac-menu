import React from "react";
import { stockQuantityLabel } from "./serviceShared";

const RIYADH = "Asia/Riyadh";

function riyadhDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: RIYADH,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function onRiyadhDay(iso, today) {
  return Boolean(iso) && riyadhDate(iso) === today;
}

function stockAmount(value) {
  return stockQuantityLabel(value);
}

function sar(minor) {
  if (!Number.isInteger(minor)) return "Not recorded";
  return `${(minor / 100).toFixed(2)} SAR`;
}

function amount(value) {
  if (!Number.isFinite(value)) return "Not recorded";
  return `${value.toFixed(2)} SAR`;
}

export function liveDayFigures(state, stockLines, now = new Date()) {
  const today = riyadhDate(now);
  const bills = (state?.bills || []).filter((bill) => onRiyadhDay(bill.finalizedAt, today));
  const grossKnown = bills.every((bill) => Number.isInteger(bill.grossMinor));
  const vatKnown = bills.every((bill) => Number.isInteger(bill.vatMinor));
  const grossMinor = bills.length === 0 ? 0 : (grossKnown ? bills.reduce((sum, bill) => sum + bill.grossMinor, 0) : null);
  const vatMinor = bills.length === 0 ? 0 : (vatKnown ? bills.reduce((sum, bill) => sum + bill.vatMinor, 0) : null);
  const netMinor = grossMinor == null || vatMinor == null ? null : grossMinor - vatMinor;
  const rate = state?.taxSetting;
  const numerator = Number(rate?.rate_numerator ?? rate?.rateNumerator);
  const denominator = Number(rate?.rate_denominator ?? rate?.rateDenominator);
  const vatLabel = !rate || (numerator === 15 && denominator === 100) ? "VAT 15%" : "VAT";
  const payments = (state?.payments || []).filter((row) => onRiyadhDay(row.recordedAt, today));
  const mix = new Map();
  payments.forEach((row) => {
    const key = row.tender || "unrecorded";
    const current = mix.get(key) || { count: 0, minor: 0, known: true };
    current.count += 1;
    if (!Number.isInteger(row.amountMinor)) current.known = false;
    else current.minor += row.amountMinor;
    mix.set(key, current);
  });
  const adjustments = (state?.adjustments || []).filter((row) => onRiyadhDay(row.createdAt, today));
  const lineAmount = (row) => {
    if (Number.isFinite(row.amount)) return row.amount;
    const item = (state?.orders || []).flatMap((order) => order.items || []).find((line) => line.id === row.itemId);
    const price = Number(item?.linePrice ?? item?.price);
    return Number.isFinite(price) ? price : null;
  };
  const kindTotal = (kind) => {
    const rows = adjustments.filter((row) => row.kind === kind);
    const amounts = rows.map(lineAmount);
    const known = amounts.every((value) => Number.isFinite(value));
    return {
      count: rows.length,
      amount: rows.length === 0 ? 0 : (known ? amounts.reduce((sum, value) => sum + value, 0) : null),
    };
  };
  const refunds = (state?.drawer || []).filter((row) => row.kind === "refund" && onRiyadhDay(row.created_at || row.createdAt, today));
  const refundKnown = refunds.every((row) => Number.isInteger(row.amount_minor) || Number.isInteger(row.amountMinor));
  const refundMinor = refunds.length === 0 ? 0 : (refundKnown
    ? refunds.reduce((sum, row) => sum + (Number.isInteger(row.amount_minor) ? row.amount_minor : row.amountMinor), 0)
    : null);
  const openTables = (state?.tables || []).filter((table) => table.status === "occupied" && !table.removed).length;
  const sessionIds = new Set(bills.map((bill) => bill.sessionId).filter(Boolean));
  (state?.sessions || []).filter((session) => session.status === "open").forEach((session) => sessionIds.add(session.id));
  let covers = 0;
  let coversKnown = true;
  sessionIds.forEach((id) => {
    const session = (state?.sessions || []).find((row) => row.id === id);
    const reservation = (state?.reservations || []).find((row) => row.id === session?.reservationId)
      || (state?.reservations || []).find((row) => row.tableId === session?.tableId && ["seated", "completed"].includes(row.status));
    if (!Number.isFinite(reservation?.partySize)) coversKnown = false;
    else covers += reservation.partySize;
  });
  const averageMinor = bills.length === 0 ? 0 : (grossMinor == null ? null : Math.round(grossMinor / bills.length));
  const counts = new Map();
  (state?.orders || []).flatMap((order) => order.items || []).forEach((item) => {
    if (item.status === "cancelled" || !onRiyadhDay(item.pricedAt, today)) return;
    const name = item.name || "Item";
    counts.set(name, (counts.get(name) || 0) + (Number(item.quantity) || 1));
  });
  const top = [...counts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 5);
  const waiting = (state?.tickets || []).filter((ticket) => ["queued", "accepted", "preparing"].includes(ticket.status));
  const waits = waiting.map((ticket) => {
    const order = (state?.orders || []).find((row) => row.id === ticket.orderId);
    const ages = (order?.items || []).map((item) => item.pricedAt).filter(Boolean).map((iso) => now.getTime() - new Date(iso).getTime());
    return ages.length ? Math.max(...ages) : null;
  }).filter((age) => Number.isFinite(age));
  const longestMinutes = waits.length ? Math.max(0, Math.round(Math.max(...waits) / 60000)) : null;
  const consumed = (stockLines || []).filter((line) => Number(line.consumedToday) > 0);
  const low = (stockLines || []).filter((line) => line.low || line.negative);
  return {
    today,
    bills: bills.length,
    grossMinor,
    vatMinor,
    netMinor,
    vatLabel,
    mix: [...mix.entries()],
    voids: kindTotal("void"),
    discounts: kindTotal("discount"),
    refunds: refunds.length,
    refundMinor,
    openTables,
    covers: coversKnown ? covers : null,
    averageMinor,
    top,
    openTickets: waiting.length,
    longestMinutes,
    consumed,
    low,
    stockLoaded: Array.isArray(stockLines),
  };
}

export default function LiveDay({ state, stockLines, stockFailed = false }) {
  const day = liveDayFigures(state, stockLines);
  function printReport() {
    window.print();
  }
  return (
    <>
      <section className="svc-card live-day" aria-label="Today">
        <h2>Today</h2>
        <p className="svc-gap">Khobar staging, {day.today}, Asia/Riyadh. Payments on this screen are simulated.</p>
        <ul className="mgr-metrics">
          <li><strong>{sar(day.grossMinor)}</strong><span>Gross sales</span></li>
          <li><strong>{day.covers == null ? "Not recorded" : day.covers}</strong><span>Covers</span></li>
          <li><strong>{sar(day.averageMinor)}</strong><span>Average check</span></li>
          <li><strong>{day.openTables}</strong><span>Open tables</span></li>
          <li><strong>{day.longestMinutes == null ? "No open tickets" : `${day.longestMinutes} min`}</strong><span>Longest kitchen wait</span></li>
          <li><strong>{day.openTickets}</strong><span>Tickets still in the kitchen</span></li>
        </ul>
      </section>
      <div className="mgr-split">
        <section className="svc-card live-top" aria-label="Top items">
          <h2>Top items</h2>
          {day.top.length === 0 ? <p>No items were priced today.</p> : (
            <ol>
              {day.top.map(([name, count]) => <li key={name}>{name} · {count}</li>)}
            </ol>
          )}
        </section>
        <section className="svc-card live-low" aria-label="Low stock">
          <h2>Low stock</h2>
          {stockFailed && <p>Stock not recorded.</p>}
          {!stockFailed && !day.stockLoaded && <p>Loading stock.</p>}
          {!stockFailed && day.stockLoaded && day.low.length === 0 && <p>No low or negative stock.</p>}
          {!stockFailed && day.stockLoaded && day.low.length > 0 && (
            <ul>
              {day.low.map((line) => (
                <li key={`${line.ingredientId}:${line.unit}`}>
                  {line.name || line.ingredientId}: {stockAmount(line.onHand)} {line.unit}{line.negative ? " · Negative" : " · Low"}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section className="svc-card eod-sheet" id="eod-report" aria-label="End of day">
        <p className="svc-kicker">NAC Hospitality</p>
        <h2>End of day</h2>
        <p>Khobar · {day.today} · Asia/Riyadh · Simulated payments · Staging</p>
        <ul>
          <li>Gross sales: {sar(day.grossMinor)}</li>
          <li>Net sales: {sar(day.netMinor)}</li>
          <li>{day.vatLabel}: {sar(day.vatMinor)}</li>
          <li>Paid checks: {day.bills}</li>
        </ul>
        <h3>Payment mix</h3>
        {day.mix.length === 0 ? <p>No payments were recorded today.</p> : (
          <ul>
            {day.mix.map(([tender, row]) => (
              <li key={tender}>{tender}: {row.count} · {row.known ? sar(row.minor) : "Not recorded"}</li>
            ))}
          </ul>
        )}
        <h3>Adjustments</h3>
        <ul>
          <li>Voids: {day.voids.count} · {day.voids.amount == null ? "Not recorded" : amount(day.voids.amount)}</li>
          <li>Discounts: {day.discounts.count} · {day.discounts.amount == null ? "Not recorded" : amount(day.discounts.amount)}</li>
          <li>Refunds: {day.refunds} · {sar(day.refundMinor)}</li>
        </ul>
        <h3>Recipe stock consumed</h3>
        {!day.stockLoaded && <p>Loading stock.</p>}
        {day.stockLoaded && day.consumed.length === 0 && <p>No recipe stock was consumed today.</p>}
        {day.stockLoaded && day.consumed.length > 0 && (
          <ul>
            {day.consumed.map((line) => (
              <li key={`${line.ingredientId}:${line.unit}`}>{line.name || line.ingredientId}: {stockAmount(line.consumedToday)} {line.unit}</li>
            ))}
          </ul>
        )}
        <button type="button" className="svc-primary" onClick={printReport}>Print end of day</button>
      </section>
      <section className="svc-card" aria-label="Demo script">
        <h2>Live demo</h2>
        <ol>
          <li>Sign in on the PIN pad. Stay on this screen.</li>
          <li>As the waiter, tap a free table, enter covers, and open it. The table shows occupied at once.</li>
          <li>Add a menu item and send it. The ticket reads Sent. The kitchen updates on its own.</li>
          <li>On the kitchen, mark that ticket ready.</li>
          <li>On the cashier, take a simulated card payment. The table returns to open and the cashier stays signed in.</li>
          <li>Open Manager. Today shows sales, covers, the average check, open tables, kitchen time, top items, and low stock.</li>
          <li>Print the end-of-day report. It is a staging print, not a Foodics close.</li>
        </ol>
      </section>
    </>
  );
}

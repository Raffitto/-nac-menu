import React from "react";
import { inventoryEvidence, managementFigures, readRestaurantEvidence } from "../unification/operationalEvidence";
import { managementHref } from "./navigation";

const LABELS = {
  overview: "Overview",
  "guest-crm": "Guest CRM",
  menu: "Menu and catalogue",
  inventory: "Inventory",
  haccp: "HACCP",
  operations: "Operations",
  analytics: "Analytics",
  ask: "Ask NAC",
  settings: "Settings",
};

function money(minor) {
  if (!Number.isInteger(minor)) return "not available";
  return `${(minor / 100).toFixed(2)} SAR`;
}

function rowsFromState(state) {
  const payments = (state.payments || []).map((payment) => ({
    kind: "payment",
    amountMinor: Number.isInteger(payment.amountMinor) ? payment.amountMinor : null,
    testMode: payment.testMode === true,
    sourceId: payment.id || null,
    occurredAt: payment.recordedAt || null,
    branchId: state.branchId || null,
    tenantId: payment.tenantId || null,
  }));
  const items = (state.orders || []).flatMap((order) => (order.items || []).map((item) => ({
    kind: "item",
    amountMinor: Number.isInteger(item.priceMinor) ? item.priceMinor : null,
    testMode: false,
    sourceId: item.id || null,
    occurredAt: item.pricedAt || null,
    catalogueItemId: item.catalogueItemId || null,
    quantity: Number.isInteger(item.quantity) ? item.quantity : null,
    branchId: state.branchId || null,
    tenantId: item.tenantId || null,
  })));
  return { payments, items };
}

export default function ManagementEvidence({ workspace, restaurant, session }) {
  const state = restaurant.state;
  const { payments, items } = rowsFromState(state);
  const figures = managementFigures([...payments, ...items]);
  const tenantId = session?.tenantId || null;
  const ask = tenantId
    ? readRestaurantEvidence(payments, { tenantId, branchId: state.branchId || null })
    : { ok: true, writable: false, writes: 0, evidence: [] };
  const inventory = items.slice(0, 8).map((item) => inventoryEvidence({
    orderItemId: item.sourceId,
    catalogueItemId: item.catalogueItemId,
    occurredAt: item.occurredAt,
    quantity: item.quantity,
  }));
  const guests = state.guests || [];
  const view = workspace.view || "overview";

  return (
    <section className="svc-card" aria-label={workspace.label} data-testid="management-evidence">
      <h2>{LABELS[workspace.id] || workspace.label}</h2>
      <p>Read from the restaurant service records already on this screen. Simulated collections are not recognized revenue.</p>
      <p>Management OS deep link: {managementHref(view)}</p>
      {(workspace.id === "overview" || workspace.id === "analytics" || workspace.id === "operations") && (
        <ul className="svc-list">
          <li>Simulated payments: {money(figures.simulatedMinor)} · {figures.labels.simulated}</li>
          <li>Actual collections: {money(figures.collectedMinor)} · {figures.labels.collected}</li>
          <li>Item sales: {money(figures.itemSalesMinor)} · {figures.labels.itemSales}</li>
          <li>Recognized revenue: {figures.labels.recognizedRevenue}</li>
          <li>Verified covers: {figures.covers == null ? "not available" : figures.covers}</li>
        </ul>
      )}
      {workspace.id === "ask" && (
        <p data-testid="ask-nac-evidence">
          Ask NAC adapter writes {ask.writes}. {tenantId ? `${ask.evidence.length} payment records matched this tenant.` : "This session has no tenant, so no operational rows were included."}
        </p>
      )}
      {workspace.id === "inventory" && (
        <ul className="svc-list">
          {inventory.length === 0 && <li>No sold lines in this snapshot.</li>}
          {inventory.map((row) => (
            <li key={row.sourceId || row.catalogueItemId || "line"}>
              {row.sourceId || "source not recorded"} · {row.recipeStatus} · stock deducted {row.stockDeducted ? "yes" : "no"}
            </li>
          ))}
        </ul>
      )}
      {workspace.id === "guest-crm" && (
        <p>{guests.length} guest profiles are on this branch snapshot. Opening this view does not create a guest.</p>
      )}
      {workspace.id === "menu" && (
        <p>Ordering uses the published catalogue. This view does not publish a draft.</p>
      )}
      {workspace.id === "haccp" && (
        <p>HACCP stays a knowledge classification. This workspace does not record temperatures or invent readings.</p>
      )}
      {workspace.id === "settings" && (
        <p>Settings remain in NAC OS management. A service PIN cannot open them.</p>
      )}
    </section>
  );
}

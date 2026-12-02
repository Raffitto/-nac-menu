import React from "react";
import { serviceActionAllowed } from "../security/servicePermissions";
import { normalizeWorkspaceRole } from "./navigation";
import { guestName, statusLabel, tableGroupLabel } from "../service/serviceShared";

function waitingRunnerHandoff(item) {
  // Snapshot must emit this label only after Kitchen completes (see preparationLabelWithHandoff).
  if (!item || item.status === "cancelled") return false;
  if (item.preparation?.needsHandoff === false) return false;
  return item.preparation?.needsHandoff === true
    || String(item?.preparation?.label || "") === "Waiting for runner handoff";
}

export default function RunnerWorkspace({ restaurant, role, dispatch }) {
  const state = restaurant.state;
  const workspaceRole = normalizeWorkspaceRole(role);
  const canServe = serviceActionAllowed(workspaceRole, "markServed");
  const canHandoff = serviceActionAllowed(workspaceRole, "confirmAffogatoHandoff");
  const ready = (state.tickets || []).filter((ticket) => ticket.status === "ready");
  const openSessionIds = new Set((state.sessions || []).filter((s) => s.status === "open").map((s) => s.id));
  const handoffItems = (state.items || state.orderItems || []).filter(waitingRunnerHandoff);
  const openItems = (state.orders || [])
    .filter((order) => !order.sessionId || !state.sessions?.length || openSessionIds.has(order.sessionId))
    .flatMap((order) => (order.items || []).map((item) => ({ ...item, orderId: order.id })));
  const pendingHandoff = [
    ...handoffItems,
    ...openItems.filter(waitingRunnerHandoff),
  ].filter((item, index, list) => list.findIndex((row) => row.id === item.id) === index);

  return (
    <section className="svc-card" aria-label="Runner">
      <h2>Runner</h2>
      <p>Affogato cups move from Kitchen pass to Bar pass before coffee starts. Delivery does not create a new order or charge.</p>

      <h3>Affogato handoff</h3>
      {pendingHandoff.length === 0 && <p>No Affogato cups waiting for runner handoff.</p>}
      <ul className="svc-list">
        {pendingHandoff.map((item) => (
          <li key={item.id}>
            <p>{item.name || "Affogato"} · Line {String(item.id).slice(0, 8)} · {item.preparation?.label || "Waiting for runner handoff"}</p>
            <button
              type="button"
              disabled={!canHandoff}
              onClick={() => dispatch(
                "confirmAffogatoHandoff",
                { itemId: item.id },
                "Runner handoff confirmed. Bar may prepare coffee.",
              )}
            >
              {canHandoff ? "Confirm Kitchen → Bar handoff" : "Handoff stays with runner or manager"}
            </button>
          </li>
        ))}
      </ul>

      <h3>Ready for delivery</h3>
      {ready.length === 0 && <p>No ready tickets.</p>}
      <ul className="svc-list">
        {ready.map((ticket) => {
          const session = (state.sessions || []).find((row) => row.id === ticket.sessionId);
          const table = session ? (state.tables || []).find((row) => row.id === session.tableId) : null;
          return (
            <li key={ticket.id}>
              <p>{table ? tableGroupLabel(state, table.id) : "Table not recorded"} · {guestName(state, session?.guestId)} · {statusLabel(ticket.status)}</p>
              <button
                type="button"
                disabled={!canServe}
                onClick={() => dispatch("markServed", ticket.orderId, "Marked served. The bill was not changed.")}
              >
                {canServe ? "Mark served" : "Delivery stays with an authorized role"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

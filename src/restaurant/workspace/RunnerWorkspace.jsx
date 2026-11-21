import React from "react";
import { serviceActionAllowed } from "../security/servicePermissions";
import { normalizeWorkspaceRole } from "./navigation";
import { guestName, statusLabel, tableGroupLabel } from "../service/serviceShared";

export default function RunnerWorkspace({ restaurant, role, dispatch }) {
  const state = restaurant.state;
  const allowed = serviceActionAllowed(normalizeWorkspaceRole(role), "markServed");
  const ready = (state.tickets || []).filter((ticket) => ticket.status === "ready");
  return (
    <section className="svc-card" aria-label="Runner">
      <h2>Runner</h2>
      <p>Ready tickets from this branch. Delivery does not create a new order.</p>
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
                disabled={!allowed}
                onClick={() => dispatch("markServed", ticket.orderId, "Marked served. The bill was not changed.")}
              >
                {allowed ? "Mark served" : "Delivery stays with an authorized role"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

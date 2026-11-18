import React, { useEffect, useState } from "react";
import { restaurantApiBase } from "../devApi/endpoint";

const DELAY_MS = 15 * 60 * 1000;

async function readState(token) {
  const response = await fetch(`${restaurantApiBase()}/state`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return response.json();
}

function money(minor) {
  if (!Number.isInteger(minor)) return "Not recorded";
  return `${(minor / 100).toFixed(2)} SAR`;
}

export default function LiveCommand({ token, inbox }) {
  const [state, setState] = useState(null);
  const [focus, setFocus] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return undefined;
    let stop = false;
    async function load() {
      try {
        const next = await readState(token);
        if (stop) return;
        if (next?.state) {
          setState(next.state);
          setError("");
        } else {
          setError(next?.reason || "Service state was not returned.");
        }
      } catch {
        if (!stop) setError("Service state is unavailable.");
      }
    }
    load();
    const timer = setInterval(load, 8000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [token]);

  if (error) return <p>{error}</p>;
  if (!state) return <p>Loading persisted service state.</p>;

  const tables = state.tables || [];
  const occupied = tables.filter((row) => row.status === "occupied" || row.status === "combined");
  const available = tables.filter((row) => row.status === "open");
  const sessions = (state.sessions || []).filter((row) => row.status === "open");
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = (state.reservations || []).filter((row) => row.date >= today && row.status !== "completed" && row.status !== "cancelled");
  const waiting = state.waitlist || [];
  const items = (state.orders || []).flatMap((order) => (order.items || []).map((item) => ({ ...item, sessionId: order.sessionId })));
  const activeKitchen = items.filter((item) => item.status === "confirmed" || item.status === "preparing");
  const delayed = activeKitchen.filter((item) => item.statusAt && now - new Date(item.statusAt).getTime() > DELAY_MS);
  const timingMissing = activeKitchen.filter((item) => !item.statusAt).length;
  const ready = items.filter((item) => item.status === "ready");
  const cleaning = (inbox?.tasks || []).filter((task) => task.status !== "completed" && String(task.kind || "").includes("clean"));
  const assists = (inbox?.notifications || []).filter((event) => event.kind === "guest_assistance" || event.kind === "bill_requested" || event.kind === "manager_requested");
  const rounds = (state.bills || []).filter((row) => Number.isInteger(row.grossMinor));
  const gross = rounds.reduce((sum, row) => sum + row.grossMinor, 0);
  const collected = (state.payments || []).reduce((sum, row) => sum + (Number.isInteger(row.amountMinor) ? row.amountMinor : 0), 0);
  const outstanding = sessions.reduce((sum, session) => {
    const bill = (state.bills || []).find((row) => row.sessionId === session.id && !row.finalizedAt) || (state.bills || []).find((row) => row.sessionId === session.id);
    return sum + (Number.isFinite(Number(bill?.outstanding)) ? Math.round(Number(bill.outstanding) * 100) : 0);
  }, 0);
  const discounts = (state.adjustments || []).filter((row) => row.kind === "discount");
  const voids = (state.adjustments || []).filter((row) => row.kind === "void");
  const refunds = (state.drawer || []).filter((row) => row.kind === "refund");
  const shift = (state.shifts || [])[0] || null;
  const selected = sessions.find((row) => row.id === focus);

  return (
    <article className="staff-card" aria-label="Live service">
      <h2>Live service</h2>
      <p>{occupied.length} occupied · {available.length} available · {sessions.length} open sessions</p>
      <p>Upcoming reservations {upcoming.length} · Waiting {waiting.length}</p>
      <p>Kitchen active {activeKitchen.length} · Ready {ready.length} · Delayed {delayed.length}{timingMissing ? ` · ${timingMissing} without a recorded time` : ""}</p>
      <p>Assistance events {assists.length} · Cleaning tasks {cleaning.length}</p>
      <p>Finalized gross {money(gross)} · Collected {money(collected)} · Open outstanding {money(outstanding)}</p>
      <p>Discounts {discounts.length} · Voids {voids.length} · Simulated refunds {refunds.length}</p>
      <p>{shift ? `Shift ${shift.status}${shift.variance_minor == null ? "" : ` · variance ${(shift.variance_minor / 100).toFixed(2)} SAR`}` : "No cashier shift is recorded."}</p>
      <p>Notifications {(inbox?.notifications || []).length}</p>
      <div>
        {sessions.map((session) => (
          <button key={session.id} type="button" aria-pressed={focus === session.id} onClick={() => setFocus(session.id)}>
            {tables.find((row) => row.id === session.tableId)?.label || session.tableId}
          </button>
        ))}
      </div>
      {selected && (
        <div>
          <h3>Table detail</h3>
          <p>Session {selected.id}</p>
          {(state.orders || []).filter((order) => order.sessionId === selected.id).flatMap((order) => order.items || []).map((item) => (
            <p key={item.id}>{item.name} · {item.status}{item.statusAt ? ` · ${item.statusAt}` : " · time not recorded"}</p>
          ))}
          {(state.bills || []).filter((row) => row.sessionId === selected.id).map((row) => (
            <p key={row.id}>{row.finalizedAt ? "Finalized round" : "Open round"} · outstanding {row.outstanding} SAR{Number.isInteger(row.vatMinor) ? ` · VAT ${(row.vatMinor / 100).toFixed(2)} SAR` : ""}</p>
          ))}
        </div>
      )}
      <h3>Incidents</h3>
      {(state.incidents || []).length === 0 && <p>No business incidents are recorded.</p>}
      {(state.incidents || []).slice(0, 12).map((row) => (
        <p key={row.id}>{row.kind} · {row.actor_email || "Actor not recorded"} · {row.reason}{row.resolution ? ` · ${row.resolution}` : ""}</p>
      ))}
    </article>
  );
}

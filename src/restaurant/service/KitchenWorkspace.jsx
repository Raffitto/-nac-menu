import React, { useEffect, useState } from "react";
import { orderLineSummary, stationLabel } from "../waiter/posActions";
import { devIntelligence } from "../devApi/client";
import { prioritizeTicket } from "../pro/commercial";
import { stationWorkload } from "../pro/phase3";
import { KDS_STORAGE, playKitchenChime, readStoredIds, rememberTicketIds, shouldPlayKitchenAlert, unseenKitchenLines, unseenKitchenTickets } from "./kitchenAlerts";
import { kitchenLineControlName, kitchenLineToken } from "./kitchenLine";
import {
  dedupeTickets,
  formatElapsed,
  guestName,
  KITCHEN_COLUMNS,
  orderForSession,
  statusLabel,
  tableGroupLabel,
  ticketDelay,
} from "./serviceShared";

function ticketTable(state, ticket) {
  const session = state.sessions.find((row) => row.id === ticket.sessionId) || null;
  const table = session ? state.tables.find((row) => row.id === session.tableId) : null;
  const order = state.orders.find((row) => row.id === ticket.orderId) || orderForSession(state, ticket.sessionId);
  return { session, table, order };
}

function viewCode(station) {
  if (station === "pass" || station === "kitchen") return "kitchen";
  return station || "";
}

function RouteControl({ item, stations, dispatch, tableLabel }) {
  const active = (stations || []).filter((station) => station.active !== false);
  const [stationId, setStationId] = useState("");
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!stationId) return;
      dispatch("routeItem", { itemId: item.id, stationId }, "Item routed. The saved price was not changed.");
    }}>
      <label>Destination
        <select aria-label={kitchenLineControlName("Choose destination for", item, tableLabel)} value={stationId} onChange={(event) => setStationId(event.target.value)}>
          <option value="">Select a station</option>
          {active.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
        </select>
      </label>
      <button type="submit" aria-label={kitchenLineControlName("Route", item, tableLabel)}>Route item</button>
    </form>
  );
}

function advanceTicket(dispatch, ticket, status, payload, success, pending, setPending) {
  const key = `${ticket.orderId}:${ticket.station}`;
  if (pending === key) return;
  setPending(key);
  const result = dispatch("setKitchenStatus", payload, success);
  const clear = () => setPending((current) => (current === key ? "" : current));
  if (result && typeof result.then === "function") result.then(clear, clear);
  else clear();
}

function pendingItems(state) {
  return (state.orders || []).flatMap((order) => (
    (order.items || [])
      .filter((item) => item.routing === "unassigned" && item.status !== "cancelled")
      .map((item) => ({ item, order }))
  ));
}

function submittedAgo(pricedAt, currentTime) {
  const at = Date.parse(pricedAt || "");
  if (!Number.isFinite(at) || !Number.isFinite(currentTime)) return "Submission time not recorded";
  return `Submitted ${formatElapsed(Math.max(0, currentTime - at))} ago`;
}

export default function KitchenWorkspace({ restaurant, dispatch, currentTime, onRole, canRoute = false, initialStation = "" }) {
  const state = restaurant.state;
  const { tickets, duplicates } = dedupeTickets(state.tickets);
  const ready = tickets.some((ticket) => ticket.status === "ready");
  const pending = pendingItems(state);
  const views = new Map([["kitchen", "Kitchen"]]);
  (state.stations || []).filter((station) => station.active !== false).forEach((station) => {
    views.set(viewCode(station.code), station.name);
  });
  tickets.forEach((ticket) => {
    const code = viewCode(ticket.station);
    if (code && !views.has(code)) views.set(code, ticket.stationName || stationLabel(code));
  });
  const [stationCode, setStationCode] = useState(initialStation || views.keys().next().value || "kitchen");
  useEffect(() => {
    if (initialStation) setStationCode(initialStation);
  }, [initialStation]);
  const [pendingTicket, setPendingTicket] = useState("");
  const [remakeMessage, setRemakeMessage] = useState("");
  const [soundOn, setSoundOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.4);
  const storage = typeof sessionStorage === "undefined" ? null : sessionStorage;
  const [alerted, setAlerted] = useState(() => readStoredIds(storage, KDS_STORAGE.alerted));
  const [acknowledged, setAcknowledged] = useState(() => readStoredIds(storage, KDS_STORAGE.acknowledged));
  const queuedLines = (state.orders || []).flatMap((order) => (order.items || []).filter((item) => item.status === "queued"));
  const freshLines = unseenKitchenLines(queuedLines, alerted);
  const fresh = unseenKitchenTickets(tickets, alerted);
  const unseenIds = [...fresh.map((ticket) => ticket.id), ...freshLines.map((item) => `line:${item.id}`)];
  const freshKey = unseenIds.join("|");
  const unackedLines = queuedLines.filter((item) => !acknowledged.includes(`line:${item.id}`));
  useEffect(() => {
    if (!shouldPlayKitchenAlert({ soundOn, muted, unseenIds: freshKey ? freshKey.split("|") : [] })) return undefined;
    playKitchenChime(volume);
    setAlerted(rememberTicketIds(storage, KDS_STORAGE.alerted, alerted, freshKey.split("|")));
    return undefined;
  }, [soundOn, muted, freshKey]);
  const selected = stationCode === "unassigned" || stationCode === "expediter" || views.has(stationCode) ? stationCode : "kitchen";
  const visibleTickets = tickets.filter((ticket) => viewCode(ticket.station) === selected);
  async function expedite(item, step, success, failure) {
    const primary = await devIntelligence({ action: "expediteItem", step, itemId: item.id });
    let result = primary;
    if ((!primary || primary.reason === "not_found") && ["collect", "deliver", "recall"].includes(step)) {
      result = await devIntelligence({ action: "advanceService", step, itemId: item.id });
    }
    setRemakeMessage(result?.ok ? success : failure);
  }

  return (
    <div className="svc-kitchen">
      <header className="svc-card">
        <h2>Kitchen display</h2>
        <div className="svc-stations" role="group" aria-label="Preparation stations">
          {[...views.entries()].map(([code, name]) => (
            <button key={code} type="button" aria-pressed={selected === code} onClick={() => setStationCode(code)}>{name}</button>
          ))}
          <button type="button" aria-pressed={selected === "unassigned"} onClick={() => setStationCode("unassigned")}>
            Unassigned{pending.length ? ` ${pending.length}` : ""}
          </button>
          <button type="button" aria-pressed={selected === "expediter"} onClick={() => setStationCode("expediter")}>Expediter</button>
        </div>
        {duplicates > 0 && (
          <p role="alert">{duplicates} duplicate ticket ids were hidden. The service keeps one ticket per order.</p>
        )}
        {ready && <button type="button" onClick={() => onRole("waiter")}>Continue to waiter</button>}
        {remakeMessage && <p role="status">{remakeMessage}</p>}
        <p>Staging test ticket. This is not a guest order.</p>
        <div className="svc-actions svc-kitchen-alerts" aria-label="Kitchen alerts">
          <details className="kitchen-sound">
            <summary>Sound · {soundOn && !muted ? "On" : "Off"}</summary>
            <div>
          <button type="button" onClick={() => { setSoundOn(true); playKitchenChime(volume); }}>Enable ticket sound</button>
          <button type="button" aria-pressed={muted} onClick={() => setMuted((current) => !current)}>{muted ? "Unmute" : "Mute"}</button>
          <label>
            Volume
            <input aria-label="Kitchen alert volume" type="range" min="0" max="1" step="0.1" value={volume} onChange={(event) => setVolume(Number(event.target.value))} />
          </label>
          <button type="button" onClick={() => playKitchenChime(volume)}>Test sound</button>
            </div>
          </details>
          <button type="button" onClick={() => setAcknowledged(rememberTicketIds(storage, KDS_STORAGE.acknowledged, acknowledged, [
            ...tickets.filter((ticket) => ticket.status === "queued").map((ticket) => ticket.id),
            ...queuedLines.map((item) => `line:${item.id}`),
          ]))}>
            Acknowledge {unackedLines.length} new
          </button>
        </div>
      </header>
      <div className="svc-kds" data-testid="kitchen-board">
        {selected === "expediter" && (
          <section aria-label="Expediter">
            <h3>Expediter</h3>
            <p>Accept, prepare, and ready follow the recorded item status. Collect, deliver, recall, and remake do not add a charge.</p>
            {stationWorkload((state.orders || []).flatMap((order) => order.items || [])).map((row) => (
              <p key={row.station}>{row.station}: {row.items} open items</p>
            ))}
            {tickets.map((ticket) => {
              const { order } = ticketTable(state, ticket);
              const items = (order?.items || []).filter((item) => item.status !== "cancelled" && item.status !== "served");
              const priority = prioritizeTicket({
                allergy: items.some((item) => item.allergyAlert),
                elapsedSeconds: null,
                targetSeconds: null,
              });
              return (
                <article key={ticket.id} className="svc-ticket">
                  <p>{ticket.stationName || stationLabel(ticket.station)} · {priority.priority} · {priority.reason}</p>
                  {items.map((item) => (
                    <p key={item.id}>
                      {item.quantity} × {item.name}
                      {item.allergyAlert ? ` · Allergy: ${item.allergyAlert}` : ""}
                      {item.courseSource === "recorded" && item.course ? ` · ${item.course}` : ""}
                      <span>Line {kitchenLineToken(item.id)}</span>
                      <button type="button" aria-label={kitchenLineControlName("Accept", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "accept", "Accepted. The price was not changed.", "Accept was not applied.")}>Accept</button>
                      <button type="button" aria-label={kitchenLineControlName("Prepare", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "prepare", "Preparing. The price was not changed.", "Prepare was not applied.")}>Prepare</button>
                      <button type="button" aria-label={kitchenLineControlName("Ready", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "ready", "Ready. The price was not changed.", "Ready was not applied.")}>Ready</button>
                      <button type="button" aria-label={kitchenLineControlName("Collect", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "collect", "Collected. The bill was not changed.", "Collection was not applied. The item must be ready and not already collected.")}>Collected</button>
                      <button type="button" aria-label={kitchenLineControlName("Deliver", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "deliver", "Delivered and marked served. No new charge was added.", "Delivery was not applied. Collect the item first.")}>Delivered</button>
                      <button type="button" aria-label={kitchenLineControlName("Recall", item, ticket.stationName || "expediter")} onClick={() => expedite(item, "recall", "Recalled to the queue. The price was not changed.", "Recall was not applied.")}>Recall</button>
                      <button type="button" aria-label={kitchenLineControlName("Remake", item, ticket.stationName || "expediter")} onClick={async () => {
                        const reason = window.prompt("Why is this item being remade?");
                        if (!reason) return;
                        const result = await devIntelligence({ action: "expediteItem", step: "remake", itemId: item.id, reason });
                        const saved = result?.ok ? result : await devIntelligence({ action: "requestRemake", itemId: item.id, reason });
                        setRemakeMessage(saved?.ok ? "Remake recorded. No charge was added." : "Remake was not recorded.");
                      }}>Remake</button>
                    </p>
                  ))}
                </article>
              );
            })}
          </section>
        )}
        {selected === "unassigned" && (
          <section aria-label="Unassigned orders">
            <h3>Unassigned orders</h3>
            <p role="status">Pending Routing. These items were not sent to a preparation station.</p>
            {pending.length === 0 && <p>No items are pending routing.</p>}
            {pending.map(({ item, order }) => {
              const session = state.sessions.find((row) => row.id === order.sessionId) || null;
              const tableLabel = session ? tableGroupLabel(state, session.tableId) : "unknown table";
              const summary = orderLineSummary(item);
              return (
                <article key={item.id} className="svc-ticket" data-routing="unassigned" data-line={kitchenLineToken(item.id)} data-new={item.status === "queued" && !acknowledged.includes(`line:${item.id}`) ? "true" : "false"}>
                  <p className="svc-table-label">{session ? tableGroupLabel(state, session.tableId) : "Table unavailable"}</p>
                  <p><span className="svc-status" data-status="queued">Pending Routing</span> Line {kitchenLineToken(item.id)}</p>
                  <p>{item.quantity} × {item.name}</p>
                  <p>{submittedAgo(item.pricedAt, currentTime)}</p>
                  {summary.preparations.map((modifier) => <p key={modifier.id}>Preparation: {modifier.name}</p>)}
                  {summary.addons.map((modifier) => <p key={modifier.id}>Add-on: {modifier.name}</p>)}
                  {summary.instructions ? <p>Special instructions: {summary.instructions}</p> : null}
                  {item.allergyAlert ? <p>Allergy: {item.allergyAlert}</p> : null}
                  <span className="svc-actions">
                    <button type="button" aria-label={kitchenLineControlName("Prepare", item, tableLabel)} onClick={() => dispatch("setItemStatus", [item.id, "preparing"], "Item is preparing.")}>Prepare item</button>
                    <button type="button" aria-label={kitchenLineControlName("Ready", item, tableLabel)} onClick={() => dispatch("setItemStatus", [item.id, "ready"], "Item is ready.")}>Item ready</button>
                    <button type="button" aria-label={kitchenLineControlName("Served", item, tableLabel)} onClick={() => dispatch("setItemStatus", [item.id, "served"], "Item served.")}>Mark served</button>
                    <button type="button" aria-label={kitchenLineControlName("Acknowledge", item, tableLabel)} onClick={() => setAcknowledged(rememberTicketIds(storage, KDS_STORAGE.acknowledged, acknowledged, [`line:${item.id}`]))}>Acknowledge line</button>
                  </span>
                  <button type="button" onClick={async () => {
                    const reason = window.prompt("Why is this item being remade?");
                    if (!reason) return;
                    const result = await devIntelligence({ action: "requestRemake", itemId: item.id, reason });
                    setRemakeMessage(result?.ok ? "Remake recorded. No charge was added." : "Remake was not recorded.");
                  }}>Request remake</button>
                  {canRoute && <RouteControl item={item} stations={state.stations || []} dispatch={dispatch} tableLabel={tableLabel} />}
                </article>
              );
            })}
          </section>
        )}
        {selected !== "unassigned" && selected !== "expediter" && KITCHEN_COLUMNS.map((column) => {
          const rows = visibleTickets.filter((ticket) => ticket.status === column.id);
          return (
            <section key={column.id} aria-label={`${column.label} tickets`}>
              <h3>{column.label}</h3>
              {rows.length === 0 && <p>No {column.label.toLowerCase()} tickets.</p>}
              {rows.map((ticket) => {
                const { session, order } = ticketTable(state, ticket);
                const items = order?.items || [];
                const sentAt = items.reduce((earliest, item) => {
                  const at = Date.parse(item.pricedAt || "");
                  if (!Number.isFinite(at)) return earliest;
                  return earliest == null || at < earliest ? at : earliest;
                }, null);
                const delay = sentAt == null
                  ? { delayed: false, elapsedMs: 0 }
                  : ticketDelay(ticket.status, sentAt, currentTime);
                return (
                  <article
                    key={ticket.id}
                    className="svc-ticket"
                    data-testid={`kitchen-ticket-${ticket.orderId}`}
                    data-status={ticket.status}
                    data-new={ticket.status === "queued" && !acknowledged.includes(ticket.id) ? "true" : "false"}
                    data-delayed={delay.delayed ? "true" : "false"}
                  >
                    <p className="svc-table-label">{session ? tableGroupLabel(state, session.tableId) : "Table unavailable"}</p>
                    <p>{session ? guestName(state, session.guestId) : "Guest unavailable"}</p>
                    <p>
                      <span className="svc-status" data-status={ticket.status}>{statusLabel(ticket.status)}</span>
                      {delay.delayed && <span className="svc-status" data-status="delayed">Delayed</span>}
                    </p>
                    <p data-testid={`ticket-timer-${ticket.orderId}`}>
                      {sentAt == null ? "Submission time not recorded" : `Elapsed ${formatElapsed(delay.elapsedMs)}`}
                    </p>
                    {items.length === 0 && <p>Waiting for items.</p>}
                    <ul className="svc-lines">
                      {items.filter((item) => item.routing === "unassigned" ? false : (!item.station || viewCode(item.station) === viewCode(ticket.station))).map((item) => (
                        <li key={item.id} data-line={kitchenLineToken(item.id)} data-new={item.status === "queued" && !acknowledged.includes(`line:${item.id}`) ? "true" : "false"}>
                          <span>{item.quantity ? `${item.quantity} × ` : ""}{item.name}</span>
                          <span>Line {kitchenLineToken(item.id)}</span>
                          <span className="svc-status" data-status={item.status}>{item.preparation?.label || statusLabel(item.status)}</span>
                          <span>{item.stationName || stationLabel(item.station)}</span>
                          <span>{submittedAgo(item.pricedAt, currentTime)}</span>
                          {(() => {
                            const summary = orderLineSummary(item);
                            return (
                              <>
                                {summary.preparations.map((modifier) => <span key={modifier.id}>Preparation: {modifier.name}</span>)}
                                {summary.addons.map((modifier) => <span key={modifier.id}>Add-on: {modifier.name}</span>)}
                                {summary.instructions ? <span>Instruction: {summary.instructions}</span> : null}
                                {item.allergyAlert ? <span>Allergy: {item.allergyAlert}</span> : null}
                              </>
                            );
                          })()}
                          {item.statusAt ? <span>Status recorded {new Date(item.statusAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span> : null}
                          {item.status !== "cancelled" && (
                            <details>
                              <summary>Item controls</summary>
                              <span className="svc-actions">
                                <button type="button" disabled={item.preparation?.needsHandoff === true} aria-label={kitchenLineControlName("Prepare", item, session ? tableGroupLabel(state, session.tableId) : "unknown table")} onClick={() => dispatch("setItemStatus", [item.id, "preparing"], "Item is preparing.")}>Prepare item</button>
                                <button type="button" disabled={item.preparation?.needsHandoff === true} aria-label={kitchenLineControlName("Ready", item, session ? tableGroupLabel(state, session.tableId) : "unknown table")} onClick={() => dispatch("setItemStatus", [item.id, "ready"], "Item is ready.")}>Item ready</button>
                                <button type="button" aria-label={kitchenLineControlName("Cancel", item, session ? tableGroupLabel(state, session.tableId) : "unknown table")} onClick={() => dispatch("setItemStatus", [item.id, "cancelled"], "Item cancellation requested.")}>Cancel item</button>
                                <button type="button" aria-label={kitchenLineControlName("Acknowledge", item, session ? tableGroupLabel(state, session.tableId) : "unknown table")} onClick={() => setAcknowledged(rememberTicketIds(storage, KDS_STORAGE.acknowledged, acknowledged, [`line:${item.id}`]))}>Acknowledge line</button>
                              </span>
                            </details>
                          )}
                        </li>
                      ))}
                    </ul>
                    <div className="svc-actions">
                      {(() => {
                        const busy = pendingTicket === `${ticket.orderId}:${ticket.station}`;
                        const payload = (status) => (state.developmentDatabase ? [ticket.orderId, status, ticket.station] : [ticket.orderId, status]);
                        const stationItems = items.filter((item) => item.status !== "cancelled" && (item.routing === "unassigned" ? false : (!item.station || viewCode(item.station) === viewCode(ticket.station))));
                        const handoffBlocked = stationItems.length > 0 && stationItems.every((item) => item.preparation?.needsHandoff === true);
                        return (
                          <>
                            <button
                              type="button"
                              className="svc-primary"
                              aria-label={`Start preparing table ${session ? tableGroupLabel(state, session.tableId) : "unknown"}`}
                              disabled={busy || !items.length || handoffBlocked || (ticket.status !== "queued" && ticket.status !== "accepted")}
                              onClick={() => advanceTicket(dispatch, ticket, "preparing", payload("preparing"), "Ticket is preparing.", pendingTicket, setPendingTicket)}
                            >
                              Start preparing
                            </button>
                            <button
                              type="button"
                              disabled={busy || !items.length || handoffBlocked || ticket.status !== "queued"}
                              onClick={() => advanceTicket(dispatch, ticket, "accepted", payload("accepted"), "Ticket accepted.", pendingTicket, setPendingTicket)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              aria-label={`Mark ready table ${session ? tableGroupLabel(state, session.tableId) : "unknown"}`}
                              disabled={busy || !items.length || handoffBlocked || ticket.status === "ready" || ticket.status === "served"}
                              onClick={() => advanceTicket(dispatch, ticket, "ready", payload("ready"), "Ticket is ready for the waiter.", pendingTicket, setPendingTicket)}
                            >
                              Mark ready
                            </button>
                            <button
                              type="button"
                              aria-label={`Mark served table ${session ? tableGroupLabel(state, session.tableId) : "unknown"}`}
                              disabled={busy || !items.length || ticket.status !== "ready"}
                              onClick={() => advanceTicket(dispatch, ticket, "served", payload("served"), "Ticket served.", pendingTicket, setPendingTicket)}
                            >
                              Mark served
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}

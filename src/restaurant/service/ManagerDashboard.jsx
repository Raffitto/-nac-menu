import React, { useEffect, useState } from "react";
import LiveDay from "./LiveDay";
import { devIntelligence } from "../devApi/client";
import { guestName, statusLabel, stockQuantityLabel, tableStatusLabel } from "./serviceShared";
import { GuestProfileEditor, MergeGuestsForm, VerifiedSeatsForm } from "./ReservationDesk";

function metric(label, value) {
  return { label, value: Number.isFinite(value) ? value : null };
}

function stockAmount(value) {
  return stockQuantityLabel(value);
}

export default function ManagerDashboard({
  restaurant,
  orderMenu = [],
  dispatch = null,
  onEditFloor = null,
  canEditFloor = false,
  canManageTableStatus = false,
  onRole = null,
  intelligence = devIntelligence,
}) {
  const state = restaurant.state;
  const [capacityNotice, setCapacityNotice] = useState("");
  const [holdTableId, setHoldTableId] = useState("");
  const [holdNotice, setHoldNotice] = useState("");
  const [holdSaving, setHoldSaving] = useState(false);
  const [stockLines, setStockLines] = useState(null);
  const [stockFailed, setStockFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    Promise.resolve(dispatch?.("stockBoard", {})).then((result) => {
      if (stop) return;
      if (!result?.ok) {
        setStockFailed(true);
        setStockLines(null);
        return;
      }
      setStockFailed(false);
      setStockLines(result.lines || []);
    }).catch(() => {
      if (!stop) {
        setStockFailed(true);
        setStockLines(null);
      }
    });
    return () => {
      stop = true;
    };
  }, []);
  const [guestNotice, setGuestNotice] = useState("");
  const [profileGuestId, setProfileGuestId] = useState("");
  const tables = (state.tables || []).filter((table) => !table.removed);
  const occupied = tables.filter((table) => table.status === "occupied");
  const available = tables.filter((table) => table.status === "open" && table.active !== false);
  const reserved = tables.filter((table) => table.status === "assigned");
  const combined = tables.filter((table) => table.status === "combined");
  const blocked = tables.filter((table) => table.status === "blocked" || table.active === false);
  const openSessions = (state.sessions || []).filter((session) => session.status === "open");
  const reservations = state.reservations || [];
  const holdTables = tables.filter((table) => table.active !== false
    && ["open", "cleaning"].includes(table.status)
    && !table.sessionId
    && !reservations.some((row) => row.tableId === table.id && ["booked", "arrived", "seated"].includes(row.status)));
  const holdTable = holdTables.find((table) => table.id === holdTableId);
  async function changeHold() {
    if (!holdTable || !dispatch) return;
    setHoldSaving(true);
    setHoldNotice("");
    try {
      const result = await dispatch("setTableHold", [holdTable.id, holdTable.status === "cleaning" ? null : "cleaning"]);
      setHoldNotice(result?.ok ? "Table status saved." : "Table status was not changed.");
    } catch {
      setHoldNotice("Table status could not be confirmed.");
    } finally {
      setHoldSaving(false);
    }
  }
  const upcoming = reservations.filter((row) => row.status === "booked");
  const arrivals = reservations.filter((row) => row.status === "arrived");
  const openOrders = (state.orders || []).filter((order) => openSessions.some((session) => session.id === order.sessionId));
  const tickets = state.tickets || [];
  const kitchenOpen = tickets.filter((ticket) => !["served", "cancelled"].includes(ticket.status));
  const delayed = tickets.filter((ticket) => ticket.status === "queued" || ticket.status === "preparing");
  const unpaid = (state.bills || []).filter((bill) => bill.status === "open");
  const cancelledOnOpen = openOrders
    .flatMap((order) => order.items || [])
    .filter((item) => item.status === "cancelled");
  const unverified = tables.filter((table) => table.active !== false && table.capacity !== "verified" && table.capacity !== "operational");
  let covers = 0;
  let coversKnown = true;
  openSessions.forEach((session) => {
    const reservation = reservations.find((row) => row.id === session.reservationId)
      || reservations.find((row) => row.tableId === session.tableId && row.status === "seated");
    if (!Number.isFinite(reservation?.partySize)) coversKnown = false;
    else covers += reservation.partySize;
  });
  if (!coversKnown) covers = null;

  const overview = [
    metric("Occupied tables", occupied.length),
    metric("Available tables", available.length),
    metric("Reserved tables", reserved.length),
    metric("Combined tables", combined.length),
    metric("Current covers", covers),
    metric("Upcoming reservations", upcoming.length),
    metric("Arrivals waiting", arrivals.length),
    metric("Active dining sessions", openSessions.length),
    metric("Open orders", openOrders.length),
    metric("Kitchen tickets", kitchenOpen.length),
    metric("Open bills", unpaid.length),
    metric("Unverified capacities", unverified.length),
  ];
  const catalogue = Array.isArray(orderMenu) ? orderMenu : (orderMenu?.lines || []);
  const assignments = state.itemStations || [];
  const unassignedProducts = catalogue.filter((line) => line.itemId && !assignments.some((row) => row.catalogueItemId === line.itemId));
  const unassignedItems = (state.orders || []).flatMap((order) => (order.items || []).filter((item) => item.routing === "unassigned" && item.status !== "cancelled"));
  if (catalogue.length) overview.push(metric("Products without a station", unassignedProducts.length));
  if (unassignedItems.length) overview.push(metric("Unassigned orders", unassignedItems.length));

  return (
    <div className="mgr-board" data-testid="manager-board">
      <section className="shift-focus" aria-label="Service priorities">
        <h2>Needs attention</h2>
        <ul>
          <li><strong>{arrivals.length}</strong> Waiting to be seated</li>
          <li><strong>{unassignedItems.length}</strong> Items without a station</li>
          <li><strong>{stockFailed ? "Unavailable" : stockLines?.filter((line) => line.low || line.negative).length ?? "…"}</strong> Low or negative stock</li>
        </ul>
      </section>
      <LiveDay state={state} stockLines={stockLines} stockFailed={stockFailed} />
      <details className="svc-card" aria-label="Branch stock">
        <summary>Branch stock</summary>
        {stockFailed ? <p>Stock unavailable.</p> : stockLines == null && <p>Loading stock.</p>}
        {stockLines && stockLines.length === 0 && <p>No staging stock is loaded for this branch.</p>}
        {stockLines && stockLines.length > 0 && (
          <ul>
            {stockLines.map((line) => (
              <li key={`${line.ingredientId}:${line.unit}`}>
                {line.name || line.ingredientId}: {line.before != null ? `${stockAmount(line.before)} → ` : ""}{stockAmount(line.onHand)} {line.unit}
                {line.moved ? `, last ${line.kind} ${line.moved} ${line.unit}` : ""}
                {line.negative ? " · Negative" : ""}
                {line.low ? ` · Low, below ${line.lowBelow || "par"}` : ""}
              </li>
            ))}
          </ul>
        )}
      </details>
      <details className="svc-card" aria-label="Restaurant overview">
        <summary>Restaurant overview</summary>
        <p className="svc-gap">
          Counts come from this branch in the local development database. Payments shown are simulated only.
        </p>
        <ul className="mgr-metrics">
          {overview.map((row) => (
            <li key={row.label}>
              <strong>{row.value == null ? "Not recorded" : row.value}</strong>
              <span>{row.label}</span>
            </li>
          ))}
        </ul>
      </details>

      <div className="mgr-grid">
        <section className="svc-card" aria-label="Floor management">
          <h2>Floor management</h2>
          <p className="svc-gap">Draft edits stay local until published. The live floor is not overwritten automatically.</p>
          <div className="desk-tools">
            {canEditFloor && onEditFloor ? (
              <button type="button" className="svc-primary desk-edit-floor" onClick={onEditFloor}>
                Edit Floor Plan
              </button>
            ) : (
              <p role="status">Floor layout changes require a management sign-in with two-factor verification.</p>
            )}
            {onRole && <button type="button" onClick={() => onRole("host")}>Open host floor</button>}
          </div>
          <h3>Table status</h3>
          {canManageTableStatus && dispatch && (
            <div className="desk-tools">
              <label>Table
                <select aria-label="Table to update" value={holdTableId} onChange={(event) => { setHoldTableId(event.target.value); setHoldNotice(""); }}>
                  <option value="">Select a free or cleaning table</option>
                  {holdTables.map((table) => <option key={table.id} value={table.id}>Table {table.label} · {tableStatusLabel(table.status)}</option>)}
                </select>
              </label>
              <button type="button" disabled={!holdTable || holdSaving} onClick={changeHold}>
                {holdTable?.status === "cleaning" ? "Finish cleaning" : "Mark for cleaning"}
              </button>
              {holdNotice && <p role="status">{holdNotice}</p>}
            </div>
          )}
          <ul className="mgr-list">
            <li><span>Occupied</span><strong>{occupied.length}</strong></li>
            <li><span>Available</span><strong>{available.length}</strong></li>
            <li><span>Reserved / awaiting</span><strong>{reserved.length}</strong></li>
            <li><span>Combined</span><strong>{combined.length}</strong></li>
            <li><span>Unavailable / blocked</span><strong>{blocked.length}</strong></li>
          </ul>
          {unverified.length > 0 && (
            <>
              <h3>Capacities needing review</h3>
              <p className="svc-gap">These tables have no verified seat count. Booking will not invent seats for them.</p>
              <ul className="mgr-list">
                {unverified.slice(0, 12).map((table) => (
                  <li key={table.id}>
                    <span>Table {table.label}</span>
                    <span>{table.capacity || "unverified"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="svc-card" aria-label="Service management">
          <h2>Service management</h2>
          <h3>Active sessions</h3>
          {openSessions.length === 0 && <p>No open dining sessions.</p>}
          <ul className="mgr-list">
            {openSessions.map((session) => {
              const table = tables.find((row) => row.id === session.tableId);
              const linked = tables.filter((row) => row.sessionId === session.id).map((row) => row.label);
              return (
                <li key={session.id}>
                  <span>
                    {table ? `Table ${table.label}` : "Table unavailable"}
                    {linked.length > 1 ? ` · linked ${linked.join("+")}` : ""}
                    {" · "}
                    {guestName(state, session.guestId)}
                  </span>
                  <span>{statusLabel(session.status)}</span>
                </li>
              );
            })}
          </ul>
          <h3>Kitchen load</h3>
          <ul className="mgr-list">
            <li><span>Active tickets</span><strong>{kitchenOpen.length}</strong></li>
            <li><span>In New / Preparing</span><strong>{delayed.length}</strong></li>
            <li><span>Ready for run</span><strong>{tickets.filter((ticket) => ticket.status === "ready").length}</strong></li>
          </ul>
          {onRole && (
            <div className="desk-tools">
              <button type="button" onClick={() => onRole("kitchen")}>Open kitchen</button>
              <button type="button" onClick={() => onRole("waiter")}>Open waiter</button>
            </div>
          )}
        </section>

        <section className="svc-card" aria-label="Commercial controls">
          <h2>Commercial controls</h2>
          <p className="svc-gap">
            Discounts, voids, and bill adjustments stay permission-gated. Waiters and hosts do not inherit these controls.
          </p>
          <ul className="mgr-list">
            <li><span>Open unpaid bills</span><strong>{unpaid.length}</strong></li>
            <li><span>Voided items on open sessions</span><strong>{cancelledOnOpen.length}</strong></li>
            <li><span>Guest orders waiting for staff</span><strong>{Number.isFinite(state.guestOrdersPending) ? state.guestOrdersPending : "Not recorded"}</strong></li>
          </ul>
          {unpaid.length > 0 && (
            <>
              <h3>Open bills</h3>
              <ul className="mgr-list">
                {unpaid.slice(0, 8).map((bill) => (
                  <li key={bill.id}>
                    <span>{bill.id}</span>
                    <span>{Number.isFinite(bill.total) ? `${bill.total} SAR` : "Total unavailable"} · {statusLabel(bill.status)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {onRole && <button type="button" onClick={() => onRole("cashier")}>Open cashier</button>}
        </section>

        <section className="svc-card" aria-label="Floor snapshot">
          <h2>Floor snapshot</h2>
          <ul className="mgr-list">
            {tables.filter((table) => ["occupied", "assigned", "combined", "blocked"].includes(table.status)).slice(0, 16).map((table) => (
              <li key={table.id}>
                <span>Table {table.label}</span>
                <span>{tableStatusLabel(table.status)}</span>
              </li>
            ))}
          </ul>
          {tables.every((table) => table.status === "open") && <p>All listed tables are available.</p>}
        </section>
      </div>

      <details className="svc-card" aria-label="Verified capacity">
        <summary>Verified capacity</summary>
        <VerifiedSeatsForm
          tables={tables}
          role="manager"
          onSubmit={async (decision) => {
            if (!decision?.body) {
              setCapacityNotice(decision?.reason || "verified_seats_required");
              return;
            }
            const result = await intelligence(decision.body);
            setCapacityNotice(result?.ok ? `Verified seats saved as ${result.seats}.` : (result?.reason || "verified_seats_required"));
          }}
        />
        {capacityNotice && <p role="status">{capacityNotice}</p>}
      </details>
      <details className="svc-card" aria-label="Guest profiles">
        <summary>Guest profiles</summary>
        <label>
          Guest
          <select aria-label="Guest to edit" value={profileGuestId} onChange={(event) => setProfileGuestId(event.target.value)}>
            <option value="">Select a guest</option>
            {(state.guests || []).map((guest) => <option key={guest.id} value={guest.id}>{guest.name}</option>)}
          </select>
        </label>
        <GuestProfileEditor
          guest={(state.guests || []).find((guest) => guest.id === profileGuestId) || null}
          role="manager"
          intelligence={intelligence}
          onNotice={setGuestNotice}
        />
        <MergeGuestsForm guests={state.guests || []} role="manager" intelligence={intelligence} onNotice={setGuestNotice} />
        {guestNotice && <p role="status">{guestNotice}</p>}
      </details>
      <StationAssignments restaurant={restaurant} orderMenu={orderMenu} dispatch={dispatch} />
    </div>
  );
}

function StationEditor({ station, dispatch }) {
  const [name, setName] = useState(station.name || "");
  const [active, setActive] = useState(station.active !== false);
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      dispatch("updateStation", { stationId: station.id, name, active }, "Station updated. Submitted tickets keep their recorded station.");
    }}>
      <span>{station.code}</span>
      <label>Name<input aria-label={`Name for ${station.code}`} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label><input type="checkbox" aria-label={`Active ${station.code}`} checked={active} onChange={(event) => setActive(event.target.checked)} /> Active</label>
      <button type="submit">Save station changes</button>
    </form>
  );
}

function PendingItems({ restaurant, stations, dispatch }) {
  const pending = (restaurant.state.orders || []).flatMap((order) => (
    (order.items || []).filter((item) => item.routing === "unassigned" && item.status !== "cancelled")
  ));
  const active = stations.filter((station) => station.active !== false);
  if (!pending.length) return <p>No items are pending routing.</p>;
  return (
    <div>
      <h3>Unassigned orders</h3>
      <p role="status">Pending Routing. These items were not sent to a preparation station.</p>
      <ul className="svc-list">
        {pending.map((item) => (
          <RouteChoice key={item.id} item={item} stations={active} dispatch={dispatch} />
        ))}
      </ul>
    </div>
  );
}

function RouteChoice({ item, stations, dispatch }) {
  const [stationId, setStationId] = useState("");
  return (
    <li>
      {item.quantity} × {item.name}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!stationId) return;
        dispatch("routeItem", { itemId: item.id, stationId }, "Item routed. The saved price was not changed.");
      }}>
        <label>Destination
          <select aria-label={`Destination for ${item.name}`} value={stationId} onChange={(event) => setStationId(event.target.value)}>
            <option value="">Select a station</option>
            {stations.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
          </select>
        </label>
        <button type="submit">Route item</button>
      </form>
    </li>
  );
}

function StationAssignments({ restaurant, orderMenu, dispatch }) {
  const stations = restaurant.state.stations || [];
  const assignments = restaurant.state.itemStations || [];
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [query, setQuery] = useState("");
  const [itemId, setItemId] = useState("");
  const [stationId, setStationId] = useState("");
  const catalogue = Array.isArray(orderMenu) ? orderMenu : (orderMenu?.lines || []);
  const unassignedOnly = query.startsWith("unassigned:");
  const needle = unassignedOnly ? "" : query.trim().toLowerCase();
  const choices = catalogue
    .filter((line) => {
      if (unassignedOnly && assignments.some((row) => row.catalogueItemId === line.itemId)) return false;
      return String(line.name || "").toLowerCase().includes(needle);
    })
    .slice(0, 40);
  if (!dispatch) return null;

  return (
      <details className="svc-card" aria-label="Kitchen routing">
      <summary>Kitchen routing</summary>
      <p className="svc-gap">A product stays Unassigned until a manager saves a station for this branch. A category name does not choose a station.</p>
      {stations.length === 0 && <p>No preparation station is configured.</p>}
      <ul className="svc-list">
        {stations.map((station) => (
          <li key={station.id}>
            <StationEditor station={station} dispatch={dispatch} />
          </li>
        ))}
      </ul>
      <PendingItems restaurant={restaurant} stations={stations} dispatch={dispatch} />
      <p>{catalogue.length ? `${catalogue.filter((line) => line.itemId && !assignments.some((row) => row.catalogueItemId === line.itemId)).length} products have no preparation station.` : "Product list is not loaded."}</p>
      <label>
        Show
        <select aria-label="Station filter" value={query.startsWith("unassigned:") ? "unassigned" : "search"} onChange={(event) => setQuery(event.target.value === "unassigned" ? "unassigned:" : "")}>
          <option value="search">Search</option>
          <option value="unassigned">Unassigned only</option>
        </select>
      </label>
      <form onSubmit={(event) => {
        event.preventDefault();
        dispatch("createStation", { code, name }, "Station saved for this branch.");
      }}>
        <label>Station name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Station code<input value={code} onChange={(event) => setCode(event.target.value)} /></label>
        <button type="submit">Save station</button>
      </form>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!itemId || !stationId) return;
        dispatch("assignItemStation", { itemId, stationId }, "Future orders for this product use this station. Submitted items keep the station they already have.");
      }}>
        <label>Find product<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label>Product
          <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
            <option value="">Select a product</option>
            {choices.map((line) => <option key={line.itemId} value={line.itemId}>{line.name}</option>)}
          </select>
        </label>
        <label>Station
          <select aria-label="Recorded stations" value={stationId} onChange={(event) => setStationId(event.target.value)}>
            <option value="">Select a station</option>
            {stations.filter((station) => station.active !== false).map((station) => (
              <option key={station.id} value={station.id}>{station.name}</option>
            ))}
          </select>
        </label>
        <button type="submit">Save route</button>
      </form>
      {assignments.length > 0 && (
        <ul className="svc-list">
          {assignments.map((row) => <li key={`${row.catalogueItemId}:${row.stationId}`}>{row.catalogueItemId} · {row.stationName}</li>)}
        </ul>
      )}
    </details>
  );
}

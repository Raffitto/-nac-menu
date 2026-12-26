import React, { useMemo, useState } from "react";
import { KHOBAR_ZONES, operationalCovers } from "../layouts/khobarFloor";
import { zonesFromPlan } from "./floorGeometry";
import FloorCanvas from "./FloorCanvas";
import { hostTables } from "./floorLayout";
import { FLOOR_SECTIONS, floorSection, minutesSeated, seatedBorder } from "./floorSections";
import { guestName, reservationByTable, tableStatusLabel } from "./serviceShared";

function serviceFor(state, table) {
  return (state.tables || []).find((row) => row.id === table.id)
    || (state.tables || []).find((row) => String(row.label) === String(table.label) && !row.removed)
    || null;
}

/** One floor for reception, waiter, and cashier. Section changes stay on this screen. */
export default function ServiceFloor({
  state,
  layout = null,
  selectedLabel = null,
  onSelect,
  hotLabel,
  owners = {},
  pickedLabels = [],
  combinePick = false,
  onPullGuest = null,
}) {
  const [section, setSection] = useState("all");
  const source = (layout ? hostTables(layout, state) : null) || (state.tables || []);
  const cards = useMemo(() => source
    .filter((table) => table.active !== false && !table.removed)
    .map((table) => {
      const service = serviceFor(state, table);
      const session = (state.sessions || []).find((row) => row.status === "open" && (row.tableId === service?.id || row.id === service?.sessionId));
      const reservation = service ? reservationByTable(state, service.id) : null;
      const minutes = minutesSeated(session?.seatedAt || reservation?.seatedAt || session?.openedAt);
      const verified = service?.capacity === "verified" && Number.isFinite(Number(service?.maxSeats));
      return {
        id: service?.id || table.id,
        label: String(table.label),
        status: service?.status || "open",
        section: floorSection({ ...table, floorId: service?.floorId || table.floorId, zone: table.zone || table.floorId }),
        minutes,
        border: seatedBorder(minutes),
        server: owners[service?.id] || owners[table.id] || session?.server || "—",
        covers: reservation?.partySize ?? session?.partySize ?? "—",
        seats: Number.isInteger(Number(service?.maxSeats)) && Number(service.maxSeats) > 0
          ? Number(service.maxSeats)
          : operationalCovers({ label: table.label, zone: table.zone || table.floorId, shape: table.shape }),
        seatNote: verified ? `${service.minSeats} to ${service.maxSeats} seats` : "Seats unverified",
        guest: reservation ? guestName(state, reservation.guestId) : "",
        x: table.x,
        y: table.y,
        table,
        zone: table.zone || service?.floorId,
        sessionId: service?.sessionId || session?.id || "",
        statusWord: tableStatusLabel(service?.status || "open"),
      };
    }), [source, state, owners]);
  const shown = section === "all" ? cards : cards.filter((card) => card.section === section);

  const mapped = state.branchId === "khobar" && layout && cards.length > 0
    && cards.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
  const zones = zonesFromPlan(layout?.zones?.length ? layout.zones : KHOBAR_ZONES);
  const selected = cards.find((card) => card.label === selectedLabel);

  return (
    <div className={mapped ? "floor-board floor-plan" : "floor-board"} data-testid="service-floor">
      {mapped && (
        <div className="floor-summary">
          <span>{selected
            ? [`Table ${selected.label}`, selected.statusWord, selected.guest, selected.server,
              selected.covers !== "—" && `${selected.covers} guests`, selected.seatNote,
              selected.minutes != null && `${selected.minutes}m`].filter(Boolean).join(" · ")
            : `${shown.length} tables · ${shown.filter((card) => card.status === "open").length} available`}</span>
        </div>
      )}
      {mapped ? (
        <FloorCanvas
          state={state}
          tables={cards.map((card) => card.table)}
          visibleLabels={section === "all" ? null : new Set(shown.map((card) => card.label))}
          zones={zones}
          areas={layout.areas || []}
          outline={layout.outline}
          selectedLabel={selectedLabel}
          hotLabel={hotLabel}
          pickedLabels={pickedLabels}
          combinePick={combinePick}
          initialFit
          onSelect={onSelect}
          onPullGuest={onPullGuest}
        />
      ) : (
        <div className="floor-cards" role="list">
          {shown.map((card) => (
            <button
              key={card.id}
              type="button"
              className={`floor-card${pickedLabels.includes(card.label) && combinePick ? " kh-combine-pick" : ""}`}
              data-label={card.label}
              data-status={card.status}
              data-section={card.section}
              data-x={card.x ?? ""}
              data-y={card.y ?? ""}
              data-zone={card.zone}
              data-shape={card.shape}
              title={[card.label, card.statusWord, card.server, card.guest, card.seatNote].filter(Boolean).join(" · ")}
              data-session={card.sessionId}
              aria-pressed={card.label === selectedLabel}
              aria-label={`Table ${card.label}. ${card.status === "open" ? "Available" : card.status === "cleaning" ? "Cleaning" : card.status}. ${card.seats == null ? "Seats not verified" : `${card.seats} seats`}. ${card.covers} guests. ${card.minutes == null ? (card.status === "occupied" || card.status === "assigned" ? "Seated" : card.statusWord) : `${card.minutes} minutes`}`}
              style={{ borderTopColor: card.border }}
              onClick={() => onSelect(card.label)}
              onPointerDown={(event) => {
                event.currentTarget.dataset.pullX = String(event.clientX);
                event.currentTarget.dataset.pullY = String(event.clientY);
              }}
              onPointerUp={(event) => {
                const startX = Number(event.currentTarget.dataset.pullX);
                const startY = Number(event.currentTarget.dataset.pullY);
                const known = Number.isFinite(startX) && Number.isFinite(startY)
                  && Number.isFinite(event.clientX) && Number.isFinite(event.clientY);
                const moved = !known || Math.abs(event.clientX - startX) + Math.abs(event.clientY - startY) > 8;
                if (moved && onPullGuest) onPullGuest(card.label, event.clientX, event.clientY);
              }}
            >
              <strong>{card.label}</strong>
              <span>{card.minutes == null ? "—" : `${card.minutes}m`}</span>
              <span>{card.server}</span>
              <span>{card.covers === "—" ? "—" : `${card.covers} guests`}</span>
              <span>{card.seats == null ? "Seats —" : `${card.seats} seats`}</span>
              <span className="svc-sr">{card.statusWord}</span>
              <span className="svc-sr">{card.seatNote}</span>
              <span className="svc-sr">{card.guest || "No guest"}</span>
              {card.guest ? <em>{card.guest}</em> : null}
            </button>
          ))}
        </div>
      )}
      <div className="floor-tabs" role="tablist" aria-label="Floors">
        <button type="button" role="tab" aria-selected={section === "all"} onClick={() => setSection("all")}>All</button>
        <span className="svc-sr">Indoor</span>
        <span className="svc-sr">Outdoor</span>
        {FLOOR_SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="kh-legend" aria-label="Table status legend">
        <span data-legend="open">Available</span>
        <span data-legend="assigned">Reserved</span>
        <span data-legend="occupied">Occupied</span>
        <span data-legend="combined">Combined</span>
        <span data-legend="arrived">Arrived</span>
        <span data-legend="cleaning">Cleaning</span>
        <span data-legend="blocked">Unavailable</span>
      </p>
    </div>
  );
}

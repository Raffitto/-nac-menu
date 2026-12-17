import React, { useMemo, useState } from "react";
import { operationalCovers } from "../layouts/khobarFloor";
import { hostTables } from "./floorLayout";
import { FLOOR_SECTIONS, floorSection, minutesSeated, seatedBorder } from "./floorSections";
import { guestName, reservationByTable } from "./serviceShared";

function serviceFor(state, table) {
  return (state.tables || []).find((row) => row.id === table.id)
    || (state.tables || []).find((row) => String(row.label) === String(table.label) && !row.removed)
    || null;
}

/** One floor for reception, waiter, and cashier. Section changes stay on this screen. */
export default function ServiceFloor({
  state,
  layout = null,
  tables: tablesProp = null,
  selectedLabel = null,
  onSelect,
  owners = {},
}) {
  const [section, setSection] = useState(FLOOR_SECTIONS[0].id);
  const source = tablesProp || (layout ? hostTables(layout, state) : null) || (state.tables || []);
  const cards = useMemo(() => source
    .filter((table) => table.active !== false && !table.removed)
    .map((table) => {
      const service = serviceFor(state, table);
      const session = (state.sessions || []).find((row) => row.status === "open" && (row.tableId === service?.id || row.id === service?.sessionId));
      const reservation = service ? reservationByTable(state, service.id) : null;
      const minutes = minutesSeated(session?.seatedAt || reservation?.seatedAt || session?.openedAt);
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
        guest: reservation ? guestName(state, reservation.guestId) : "",
      };
    }), [source, state, owners]);
  const visible = cards.filter((card) => card.section === section);

  return (
    <div className="floor-board" data-testid="service-floor">
      <div className="floor-cards" role="list">
        {visible.map((card) => (
          <button
            key={card.id}
            type="button"
            className="floor-card"
            data-label={card.label}
            data-status={card.status}
            data-section={card.section}
            aria-pressed={card.label === selectedLabel}
            aria-label={`Table ${card.label}. ${card.status === "open" ? "Open" : card.status === "cleaning" ? "Cleaning" : card.status}. ${card.seats == null ? "Seats not verified" : `${card.seats} seats`}. ${card.covers} guests. ${card.minutes == null ? (card.status === "occupied" || card.status === "assigned" ? "Seated" : "Open") : `${card.minutes} minutes`}`}
            style={{ borderTopColor: card.border }}
            onClick={() => onSelect(card.label)}
          >
            <strong>{card.label}</strong>
            <span>{card.minutes == null ? "—" : `${card.minutes}m`}</span>
            <span>{card.server}</span>
            <span>{card.covers === "—" ? "—" : `${card.covers} guests`}</span>
            <span>{card.seats == null ? "Seats —" : `${card.seats} seats`}</span>
            {card.guest ? <em>{card.guest}</em> : null}
          </button>
        ))}
      </div>
      <div className="floor-tabs" role="tablist" aria-label="Floors">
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
    </div>
  );
}

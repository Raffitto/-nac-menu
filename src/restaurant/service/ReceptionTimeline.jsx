import React, { useRef } from "react";
import { guestName } from "./serviceShared";
import { strictWindow } from "../pro/phase4";
import { isVipArrival, timelineSlots } from "../pro/phase5Reservations";

function windowsOverlap(left, right) {
  if (!left || !right) return false;
  return left.start < right.end && right.start < left.end;
}

function canDrag(row) {
  return ["booked", "arrived"].includes(row?.status) && Number.isInteger(row.durationMinutes);
}

export default function ReceptionTimeline({ state, reservations, shift, onMoveTime }) {
  const dragging = useRef(null);
  const rows = reservations.filter((row) => ["booked", "arrived", "seated"].includes(row.status));
  const byTable = new Map();
  rows.forEach((row) => {
    const table = state.tables.find((item) => item.id === row.tableId);
    const key = table ? table.label : "Unassigned";
    const list = byTable.get(key) || [];
    list.push(row);
    byTable.set(key, list);
  });
  const tables = [...byTable.keys()].sort((left, right) => Number(left) - Number(right) || left.localeCompare(right));
  const slots = onMoveTime ? timelineSlots(shift) : [];
  function guestFor(row) {
    return state.guests?.find((guest) => guest.id === row.guestId) || null;
  }
  function dropOn(slot, event) {
    event.preventDefault();
    const id = event.dataTransfer?.getData("application/x-nac-reservation") || dragging.current;
    dragging.current = null;
    const reservation = reservations.find((row) => row.id === id);
    if (!reservation || !onMoveTime || !canDrag(reservation)) return;
    onMoveTime(reservation, slot);
  }
  return (
    <div className="desk-timeline" aria-label="Reservation timeline">
      <p>
        {shift ? `${shift.label} ${shift.start}–${shift.end}` : "Service"}
        . Duration uses the recorded reservation. A missing time is not a turnover estimate.
      </p>
      {slots.length > 0 && (
        <div role="list" aria-label="Timeline time slots">
          {slots.map((slot) => (
            <button
              key={slot}
              type="button"
              data-time={slot}
              aria-label={`Drop reservation at ${slot}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => dropOn(slot, event)}
            >
              {slot}
            </button>
          ))}
        </div>
      )}
      {tables.length === 0 && <p>No reservations in this shift.</p>}
      {tables.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Table</th>
              <th>Reservations</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((label) => {
              const list = byTable.get(label);
              const overlap = list.some((row, index) => list.slice(index + 1).some((other) => windowsOverlap(strictWindow(row), strictWindow(other))));
              return (
                <tr key={label}>
                  <td>{label}</td>
                  <td className={overlap ? "is-overlap" : undefined}>
                    {list.map((row) => {
                      const guest = guestFor(row);
                      const savedMinutes = Number.isInteger(row.durationMinutes) ? row.durationMinutes : null;
                      const drag = canDrag(row);
                      return (
                        <div key={row.id}>
                          <button
                            type="button"
                            draggable={drag}
                            aria-label={`Move ${guestName(state, row.guestId)} from ${row.time || "unrecorded time"}`}
                            onDragStart={(event) => {
                              if (!drag) {
                                event.preventDefault();
                                return;
                              }
                              dragging.current = row.id;
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("application/x-nac-reservation", row.id);
                            }}
                          >
                            {row.time || "Time not recorded"} · {guestName(state, row.guestId)} · {row.partySize}
                            {savedMinutes == null ? " · Duration not recorded" : ` · ${savedMinutes} min`}
                            {row.status === "seated" ? " · seated" : ""}
                            {isVipArrival(row, guest) ? " · VIP arrival" : ""}
                            {overlap ? " · overlaps" : ""}
                          </button>
                        </div>
                      );
                    })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

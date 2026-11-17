import React from "react";
import { guestName } from "./serviceShared";
import { reservationWindow, windowsOverlap } from "./seatingAdvice";

export default function ReceptionTimeline({ state, reservations, shift }) {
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
  return (
    <div className="desk-timeline" aria-label="Reservation timeline">
      <p>
        {shift ? `${shift.label} ${shift.start}–${shift.end}` : "Service"}
        . Duration uses the recorded reservation. A missing time is not a turnover estimate.
      </p>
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
              const overlap = list.some((row, index) => list.slice(index + 1).some((other) => windowsOverlap(reservationWindow(row), reservationWindow(other))));
              return (
                <tr key={label}>
                  <td>{label}</td>
                  <td className={overlap ? "is-overlap" : undefined}>
                    {list.map((row) => {
                      const window = reservationWindow(row);
                      const minutes = window ? Math.round((window.end - window.start) / 60000) : null;
                      return (
                        <div key={row.id}>
                          {row.time || "Time not recorded"} · {guestName(state, row.guestId)} · {row.partySize}
                          {minutes ? ` · ${minutes} min` : ""}
                          {overlap ? " · overlaps" : ""}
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

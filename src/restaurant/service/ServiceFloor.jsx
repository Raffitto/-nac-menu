import React, { useState } from "react";
import FloorCanvas from "./FloorCanvas";
import { hostTables } from "./floorLayout";

/** One Khobar floor for reception, waiter, and cashier. */
export default function ServiceFloor({
  state,
  layout = null,
  tables: tablesProp = null,
  selectedLabel = null,
  onSelect,
  hotLabel = null,
  pickedLabels = [],
  combinePick = false,
  onPullGuest,
}) {
  const [floorFilter, setFloorFilter] = useState("all");
  const tables = tablesProp || (layout ? hostTables(layout, state) : null);
  const floors = [...new Set((state.tables || []).map((row) => row.floorId).filter(Boolean))];
  const shown = tables
    ? tables.filter((table) => {
      if (floorFilter === "all") return true;
      const service = (state.tables || []).find((row) => row.label === table.label);
      return (service?.floorId || table.floorId || table.zone) === floorFilter;
    })
    : undefined;
  const numberTables = (state.tables || [])
    .filter((row) => row.active !== false && !row.removed && (floorFilter === "all" || row.floorId === floorFilter))
    .slice()
    .sort((left, right) => Number(left.label) - Number(right.label) || String(left.label).localeCompare(String(right.label)));

  return (
    <div data-testid="service-floor">
      <div className="desk-floors" role="group" aria-label="Floors">
        <button type="button" aria-pressed={floorFilter === "all"} onClick={() => setFloorFilter("all")}>All floors</button>
        {floors.map((floor) => (
          <button key={floor} type="button" aria-pressed={floorFilter === floor} onClick={() => setFloorFilter(floor)}>{floor}</button>
        ))}
      </div>
      <FloorCanvas
        state={state}
        zones={layout?.zones}
        tables={shown}
        selectedLabel={selectedLabel}
        hotLabel={hotLabel}
        pickedLabels={pickedLabels}
        combinePick={combinePick}
        initialFit
        onSelect={onSelect}
        onPullGuest={onPullGuest}
      />
      <details className="desk-numbers">
        <summary>Table numbers</summary>
        <div aria-label="Table numbers">
          {numberTables.map((table) => (
            <button
              key={table.id}
              type="button"
              data-status={table.status}
              aria-pressed={table.label === selectedLabel}
              onClick={() => onSelect(table.label)}
            >
              {table.label}
            </button>
          ))}
        </div>
      </details>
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

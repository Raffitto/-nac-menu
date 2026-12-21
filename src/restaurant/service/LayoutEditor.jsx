import React, { useEffect, useRef, useState } from "react";
import FloorCanvas from "./FloorCanvas";
import {
  activeLayout,
  addCombination,
  addStructure,
  AREA_LABELS,
  addArea,
  addTable,
  alignTables,
  commitHistory,
  createHistory,
  defaultLayoutDocument,
  duplicateLayout,
  duplicateTable,
  editArea,
  editTable,
  publishLayout,
  redoHistory,
  restoreLayoutVersion,
  DEFAULT_SHIFTS,
  saveLayoutDocument,
  loadLayoutDocument,
  LAYOUT_STORAGE_KEY,
  serviceLock,
  snapValue,
  stageHistory,
  undoHistory,
} from "./layoutDocument";
import {
  addOutlinePoint,
  alignTablesTo,
  arrangeTables,
  closeOutline,
  deleteZoneVertex,
  distributeTables,
  emptyOutline,
  insertZoneVertex,
  localReference,
  moveTables,
  rotateTables,
  zonesFromPlan,
} from "./floorGeometry";
import { KHOBAR_ZONES } from "../layouts/khobarFloor";

const ZONES = ["indoor", "outdoor", "bar", "kitchen", "waiting"];

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const current = points[index];
    const prior = points[previous];
    const crosses = (current.y > y) !== (prior.y > y)
      && x < ((prior.x - current.x) * (y - current.y)) / ((prior.y - current.y) || 1) + current.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export default function LayoutEditor({ serviceState, layoutStorage, initialDocument, onClose, onSaved, onOperate, databaseMode = false }) {
  const [history, setHistory] = useState(() => createHistory(initialDocument || defaultLayoutDocument()));
  const [selectedId, setSelectedId] = useState(null);
  const [snap, setSnap] = useState(true);
  const [grid, setGrid] = useState(true);
  const [layoutName, setLayoutName] = useState("");
  const [notice, setNotice] = useState("");
  const document = history.present;
  const layout = activeLayout(document);
  const selected = layout.tables.find((table) => table.id === selectedId) || null;
  const serviceRow = selected ? serviceState.tables.find((row) => row.id === selected.id) : null;
  const lock = selected ? serviceLock(serviceState, selected.label) : null;
  const [minDraft, setMinDraft] = useState("");
  const [maxDraft, setMaxDraft] = useState("");
  const [pickedIds, setPickedIds] = useState([]);
  const [tool, setTool] = useState("select");
  const [columns, setColumns] = useState("4");
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState("indoor");
  const [vertexIndex, setVertexIndex] = useState(0);
  const zoneBaseline = useRef(null);
  const moveBaseline = useRef(null);
  const planZones = zonesFromPlan(layout.zones?.length ? layout.zones : KHOBAR_ZONES);

  useEffect(() => {
    function onKey(event) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      setHistory(event.shiftKey ? redoHistory : undoHistory);
    }
    function warn(event) {
      if (!history.past.length) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", warn);
    };
  }, [history.past.length]);

  useEffect(() => {
    setMinDraft(serviceRow?.capacity === "verified" ? String(serviceRow.minSeats) : "");
    setMaxDraft(serviceRow?.capacity === "verified" ? String(serviceRow.maxSeats) : "");
  }, [serviceRow?.id, serviceRow?.capacity, serviceRow?.minSeats, serviceRow?.maxSeats]);

  function apply(result) {
    if (!result.ok) {
      setNotice(result.reason === "table_in_service"
        ? `Table ${selected?.label || ""} is ${result.status}. The layout keeps it.`
        : result.reason.replaceAll("_", " "));
      return;
    }
    setHistory((current) => commitHistory(current, result.document));
    if (result.table) setSelectedId(result.table.id);
    setNotice("");
  }

  function patch(next) {
    if (!selected) return;
    const point = { ...next };
    if (point.x != null) point.x = snapValue(point.x, snap);
    if (point.y != null) point.y = snapValue(point.y, snap);
    apply(editTable(document, layout.id, selected.id, point, serviceState));
  }

  function capacityLabel(table) {
    const service = serviceState.tables.find((row) => row.id === table.id);
    if (service?.capacity === "verified") return `${service.minSeats}–${service.maxSeats}`;
    if (service?.removed) return "removed";
    if (service && service.active === false) return "inactive";
    return "seats unverified";
  }

  function setCapacity() {
    if (!serviceRow) {
      setNotice("This table is not in the service book. Seats stay unverified.");
      return;
    }
    const result = onOperate(
      "configureCapacity",
      [serviceRow.id, { minSeats: Number(minDraft), maxSeats: Number(maxDraft) }],
      `Table ${serviceRow.label} seats ${minDraft} to ${maxDraft}.`,
    );
    if (!result?.ok) setNotice("Enter a minimum and a maximum. Empty seats stay unverified.");
  }

  function toggleActive(checked) {
    if (!serviceRow) {
      patch({ active: checked });
      return;
    }
    const result = onOperate(
      checked ? "activateTable" : "deactivateTable",
      serviceRow.id,
      checked ? `Table ${serviceRow.label} is active.` : `Table ${serviceRow.label} is inactive.`,
    );
    if (!result?.ok) setNotice(`Table ${serviceRow.label} stays ${serviceRow.status}.`);
  }

  function retire() {
    if (!selected || lock) return;
    if (serviceRow) {
      if (serviceRow.active !== false) {
        const off = onOperate("deactivateTable", serviceRow.id, `Table ${serviceRow.label} is inactive.`);
        if (!off?.ok) {
          setNotice(`Table ${serviceRow.label} stays in service.`);
          return;
        }
      }
      const removed = onOperate("removeTable", serviceRow.id, `Table ${serviceRow.label} is removed from service. Its identity is kept.`);
      if (!removed?.ok) {
        setNotice(`Table ${serviceRow.label} is inactive and still on the book.`);
        return;
      }
    }
    apply(editTable(document, layout.id, selected.id, { active: false, removed: true }, serviceState));
  }

  function selectionIds() {
    return [...new Set([selected?.id, ...pickedIds].filter(Boolean))];
  }

  function replaceTables(nextTables) {
    apply({
      ok: true,
      document: {
        ...document,
        layouts: document.layouts.map((row) => (row.id === layout.id ? { ...row, tables: nextTables } : row)),
      },
    });
  }

  function replaceLayout(patch) {
    apply({
      ok: true,
      document: {
        ...document,
        layouts: document.layouts.map((row) => (row.id === layout.id ? { ...row, ...patch } : row)),
      },
    });
  }

  function applySelection(result) {
    if (!result.ok) {
      setNotice(result.reason.replaceAll("_", " "));
      return;
    }
    replaceTables(result.tables);
  }

  function chooseTable(table, additive) {
    const grouped = table.designGroupId
      ? layout.tables.filter((row) => row.designGroupId === table.designGroupId).map((row) => row.id)
      : [table.id];
    setSelectedId(table.id);
    setPickedIds((ids) => {
      if (!additive) return grouped;
      const present = grouped.every((id) => ids.includes(id));
      return present ? ids.filter((id) => !grouped.includes(id)) : [...new Set([...ids, ...grouped])];
    });
  }

  function stageZones(next, commit) {
    const documentNext = {
      ...document,
      layouts: document.layouts.map((row) => (row.id === layout.id ? { ...row, zones: next } : row)),
    };
    setHistory((current) => {
      const staged = stageHistory(current, documentNext, commit, zoneBaseline.current);
      zoneBaseline.current = staged.baseline;
      return staged.history;
    });
  }

  const [saving, setSaving] = useState(false);
  const [hasDraft, setHasDraft] = useState(() => databaseMode && Boolean(layoutStorage?.getItem(LAYOUT_STORAGE_KEY)));

  async function changeHold() {
    setSaving(true);
    try {
      const next = serviceRow.status === "cleaning" ? null : "cleaning";
      const result = await onOperate("setTableHold", [serviceRow.id, next]);
      setNotice(result?.ok ? "Table status saved for this branch." : "Table status was not changed.");
    } catch {
      setNotice("Table status could not be confirmed.");
    } finally {
      setSaving(false);
    }
  }

  async function save(next, published = false) {
    if (databaseMode) {
      setSaving(true);
      try {
        const result = await onSaved(next);
        if (!result?.ok) {
          setNotice("Floor not saved. Check your access and the latest table state.");
          return false;
        }
      } catch {
        setNotice("Save could not be confirmed. Check your connection.");
        return false;
      } finally {
        setSaving(false);
      }
      if (published) apply({ ok: true, document: next });
      setNotice(published ? "Published version saved. Occupied tables stay in service." : "Layout saved for this branch.");
    } else {
      saveLayoutDocument(layoutStorage, next);
      onSaved(next);
      if (published) apply({ ok: true, document: next });
      setNotice(published ? "Published version saved in this browser only. It is not a production database." : "Layout saved in development storage.");
    }
    return true;
  }

  function loadReference(file) {
    if (!file) return;
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      replaceLayout({ reference: localReference({ dataUrl: canvas.toDataURL("image/jpeg", 0.72) }) });
      URL.revokeObjectURL(url);
      setNotice("Reference image stays on this computer. It is not an architectural measurement.");
    };
    image.src = url;
  }

  return (
    <div className="le-shell">
      <header className="le-bar le-tools" aria-label="Floor designer">
        <button type="button" aria-pressed={tool === "select"} onClick={() => setTool("select")}>Select</button>
        <button type="button" aria-pressed={multiSelect} onClick={() => setMultiSelect((value) => !value)}>Multi-select</button>
        <span>{pickedIds.length} tables selected</span>
        <button type="button" onClick={() => setPickedIds(layout.tables.map((table) => table.id))}>Select all</button>
        <button type="button" onClick={() => setPickedIds([])}>Clear</button>
        <button type="button" aria-pressed={tool === "draw"} onClick={() => setTool("draw")}>Draw walls</button>
        <button type="button" onClick={() => apply(addTable(document, layout.id))}>Add table</button>
        <details className="le-menu">
          <summary>Arrange</summary>
          <button type="button" onClick={() => applySelection(alignTablesTo(layout.tables, selectionIds(), "left"))}>Align left</button>
          <button type="button" onClick={() => applySelection(alignTablesTo(layout.tables, selectionIds(), "right"))}>Align right</button>
          <button type="button" onClick={() => applySelection(alignTablesTo(layout.tables, selectionIds(), "top"))}>Align top</button>
          <button type="button" onClick={() => applySelection(alignTablesTo(layout.tables, selectionIds(), "center"))}>Align center</button>
          <button type="button" onClick={() => applySelection(distributeTables(layout.tables, selectionIds(), "horizontal"))}>Distribute</button>
          <button type="button" onClick={() => applySelection(arrangeTables(layout.tables, selectionIds(), { columns: 1, gapX: 0, gapY: 8, originX: 12, originY: 18 }))}>Rows</button>
          <button type="button" onClick={() => applySelection(arrangeTables(layout.tables, selectionIds(), { columns: Math.max(selectionIds().length, 1), gapX: 8, gapY: 0, originX: 12, originY: 18 }))}>Columns</button>
          <label>
            Grid columns
            <input aria-label="Grid columns" inputMode="numeric" value={columns} onChange={(event) => setColumns(event.target.value)} />
          </label>
          <button type="button" onClick={() => applySelection(arrangeTables(layout.tables, selectionIds(), { columns: Number(columns) || 4 }))}>Arrange grid</button>
          <button type="button" onClick={() => replaceTables(rotateTables(layout.tables, selectionIds(), 90))}>Rotate group</button>
          <button type="button" onClick={() => {
            const groupId = `design-${Date.now()}`;
            replaceTables(layout.tables.map((table) => (pickedIds.includes(table.id) ? { ...table, designGroupId: groupId } : table)));
          }}>Group</button>
          <button type="button" onClick={() => replaceTables(layout.tables.map((table) => (pickedIds.includes(table.id) ? { ...table, designGroupId: null } : table)))}>Ungroup</button>
          <button type="button" onClick={() => {
            const zone = planZones.find((row) => row.id === selectedZoneId);
            if (!zone) return;
            setPickedIds(layout.tables.filter((table) => pointInPolygon(Number(table.x), Number(table.y), zone.points)).map((table) => table.id));
          }}>Select in zone</button>
          <button type="button" onClick={() => {
            const inserted = insertZoneVertex(planZones, selectedZoneId, vertexIndex);
            stageZones(inserted, true);
            setVertexIndex(vertexIndex + 1);
          }}>Insert corner</button>
          <button type="button" onClick={() => {
            const removed = deleteZoneVertex(planZones, selectedZoneId, vertexIndex);
            if (!removed.ok) setNotice("A wall outline needs at least three corners.");
            else stageZones(removed.zones, true);
          }}>Delete corner</button>
        </details>
        <button type="button" onClick={() => setHistory(undoHistory)} disabled={!history.past.length}>Undo</button>
        <button type="button" onClick={() => setHistory(redoHistory)} disabled={!history.future.length}>Redo</button>
        <button type="button" disabled={saving || !layoutStorage} onClick={() => {
          try {
            saveLayoutDocument(layoutStorage, document);
            setHasDraft(true);
            setNotice("Draft saved on this device only.");
          } catch {
            setNotice("Draft could not be saved on this device.");
          }
        }}>Save draft</button>
        {databaseMode && hasDraft && <button type="button" disabled={saving} onClick={() => {
          apply({ ok: true, document: loadLayoutDocument(layoutStorage) });
        }}>Load local draft</button>}
        {databaseMode && <button type="button" disabled={saving} onClick={() => save(document)}>Save layout</button>}
      </header>
      <details className="le-more">
        <summary>Layout settings</summary>
      <header className="le-bar">
        <strong>{layout.name}</strong>
        <label className="le-file">
          Trace image
          <input aria-label="Reference floor image" type="file" accept="image/*" onChange={(event) => loadReference(event.target.files?.[0])} />
        </label>
        <button type="button" onClick={() => {
          const closed = closeOutline(layout.outline || emptyOutline());
          if (!closed.ok) {
            setNotice("Add at least three wall points before closing the outline.");
            return;
          }
          replaceLayout({ outline: closed.outline });
        }}>Close outline</button>
        <button type="button" onClick={() => setHistory(undoHistory)} disabled={!history.past.length}>Undo</button>
        <button type="button" onClick={() => setHistory(redoHistory)} disabled={!history.future.length}>Redo</button>
        <button type="button" onClick={() => apply(addTable(document, layout.id))}>Add table</button>
        {AREA_LABELS.map((label) => (
          <button key={label} type="button" onClick={() => apply(addArea(document, layout.id, label))}>{label}</button>
        ))}
        <button type="button" disabled={!selected} onClick={() => selected && apply(duplicateTable(document, layout.id, selected.id))}>Duplicate table</button>
        <button type="button" onClick={() => apply(addStructure(document, layout.id, "entrance"))}>Add entrance</button>
        <button type="button" disabled={saving} onClick={async () => {
          const published = publishLayout(document, layout.id);
          if (!published.ok) {
            setNotice(published.reason.replaceAll("_", " "));
            return;
          }
          await save(published.document, true);
        }}>Publish version</button>
        <button type="button" aria-pressed={grid} onClick={() => setGrid((value) => !value)}>Grid</button>
        <button type="button" aria-pressed={snap} onClick={() => setSnap((value) => !value)}>Snap</button>
        {!databaseMode && <button type="button" disabled={saving} onClick={() => save(document)}>Save layout</button>}
        <button type="button" onClick={() => { setHistory(createHistory(initialDocument)); setNotice(""); }}>Cancel</button>
        <button type="button" onClick={() => setHistory(createHistory(defaultLayoutDocument()))}>Restore default</button>
        <button type="button" onClick={onClose}>Close editor</button>
      </header>
      </details>
      {notice && <p role="status">{notice}</p>}
      <div className="le-body">
        <aside className="le-list" aria-label="Layout tables">
          <label>
            Layout name
            <input value={layoutName} onChange={(event) => setLayoutName(event.target.value)} />
          </label>
          <button type="button" onClick={() => apply(duplicateLayout(document, layout.id, layoutName || "Shift copy"))}>
            New layout
          </button>
          <label>
            Service period
            <select
              aria-label="Service period"
              value={layout.period}
              onChange={(event) => apply({
                ok: true,
                document: {
                  ...document,
                  layouts: document.layouts.map((row) => (row.id === layout.id ? { ...row, period: event.target.value } : row)),
                },
              })}
            >
              <option value="all">All service</option>
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="evening">Evening</option>
            </select>
          </label>
          {(layout.shifts || DEFAULT_SHIFTS).map((shift) => (
            <div key={shift.id} className="le-shift">
              <span>{shift.label}</span>
              <input
                aria-label={`${shift.label} starts`}
                value={shift.start}
                onChange={(event) => apply({
                  ok: true,
                  document: {
                    ...document,
                    layouts: document.layouts.map((row) => (row.id === layout.id ? {
                      ...row,
                      shifts: (row.shifts || DEFAULT_SHIFTS).map((item) => (item.id === shift.id ? { ...item, start: event.target.value } : item)),
                    } : row)),
                  },
                })}
              />
              <input
                aria-label={`${shift.label} ends`}
                value={shift.end}
                onChange={(event) => apply({
                  ok: true,
                  document: {
                    ...document,
                    layouts: document.layouts.map((row) => (row.id === layout.id ? {
                      ...row,
                      shifts: (row.shifts || DEFAULT_SHIFTS).map((item) => (item.id === shift.id ? { ...item, end: event.target.value } : item)),
                    } : row)),
                  },
                })}
              />
            </div>
          ))}
          <ul>
            {document.layouts.map((row) => (
              <li key={row.id}>
                <button type="button" aria-pressed={row.id === document.activeId} onClick={() => apply({ ok: true, document: { ...document, activeId: row.id } })}>
                  {row.name} · {row.period}
                </button>
              </li>
            ))}
          </ul>
          <ul>
            {layout.tables.map((table) => (
              <li key={table.id}>
                <button type="button" aria-pressed={table.id === selectedId} onClick={() => setSelectedId(table.id)}>
                  {table.label} · {capacityLabel(table)}
                  {serviceLock(serviceState, table.label) ? " · in service" : ""}
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <FloorCanvas
          state={serviceState}
          tables={layout.tables}
          areas={layout.areas || []}
          outline={layout.outline}
          reference={layout.reference}
          drawMode={tool === "draw"}
          wallEdit
          zones={planZones}
          selectedZoneId={selectedZoneId}
          multiSelect={multiSelect}
          onSelectZone={setSelectedZoneId}
          onZones={stageZones}
          onMarquee={(labels) => {
            const ids = layout.tables.filter((table) => labels.includes(table.label)).map((table) => table.id);
            setPickedIds((current) => [...new Set([...current, ...ids])]);
          }}
          initialFit
          selectedLabel={selected?.label}
          pickedLabels={layout.tables.filter((table) => pickedIds.includes(table.id)).map((table) => table.label)}
          showGrid={grid}
          showInactive
          onPlanPoint={(point) => replaceLayout({ outline: addOutlinePoint(layout.outline || emptyOutline(), point) })}
          onSelect={(label, event) => {
            const table = layout.tables.find((row) => row.label === label);
            if (!table) return;
            chooseTable(table, Boolean(event?.shiftKey) || multiSelect);
          }}
          onMove={(label, next) => {
            const table = layout.tables.find((row) => row.label === label);
            if (!table) return;
            const commit = Boolean(next?.commit);
            setSelectedId(table.id);
            const ids = pickedIds.includes(table.id) && pickedIds.length > 1 ? pickedIds : [table.id];
            const dx = snapValue(next.x, snap) - Number(table.x);
            const dy = snapValue(next.y, snap) - Number(table.y);
            const moved = ids.length > 1
              ? moveTables(layout.tables, ids, dx, dy)
              : layout.tables.map((row) => (row.id === table.id ? { ...row, x: snapValue(next.x, snap), y: snapValue(next.y, snap) } : row));
            const documentNext = {
              ...document,
              layouts: document.layouts.map((row) => (row.id === layout.id ? { ...row, tables: moved } : row)),
            };
            setHistory((current) => {
              const staged = stageHistory(current, documentNext, commit, moveBaseline.current);
              moveBaseline.current = staged.baseline;
              return staged.history;
            });
          }}
          onMoveArea={(areaId, next) => {
            const result = editArea(document, layout.id, areaId, next);
            if (result.ok) setHistory((current) => ({ ...current, present: result.document }));
          }}
          onResize={(label, size) => {
            const table = layout.tables.find((row) => row.label === label);
            if (!table) return;
            const result = editTable(document, layout.id, table.id, size, serviceState);
            if (result.ok) setHistory((current) => ({ ...current, present: result.document }));
          }}
        />
        <aside className="le-props" aria-label="Table properties">
          {!selected && <p>Select a table.</p>}
          {selected && (
            <form onSubmit={(event) => event.preventDefault()}>
              <p>Table {selected.label}</p>
              {databaseMode && serviceRow?.active && !lock && ["open", "cleaning"].includes(serviceRow.status) && (
                <button type="button" disabled={saving} onClick={changeHold}>
                  {serviceRow.status === "cleaning" ? "Finish cleaning" : "Mark for cleaning"}
                </button>
              )}
              <label>
                Table number
                <input value={selected.label} disabled={Boolean(lock) || Boolean(serviceRow)} onChange={(event) => patch({ label: event.target.value })} />
              </label>
              <label>
                Name
                <input value={selected.name} onChange={(event) => patch({ name: event.target.value })} />
              </label>
              <label>
                Shape
                <select value={selected.shape} onChange={(event) => patch({ shape: event.target.value })}>
                  <option value="round">Round</option>
                  <option value="square">Square</option>
                  <option value="rect">Rectangular</option>
                  <option value="oval">Oval</option>
                  <option value="booth">Booth</option>
                  <option value="sofa">Sofa seating</option>
                  <option value="counter">Counter seating</option>
                  <option value="communal">Communal table</option>
                </select>
              </label>
              <label>
                Minimum seats
                <input
                  inputMode="numeric"
                  value={minDraft}
                  placeholder="Unverified"
                  onChange={(event) => setMinDraft(event.target.value)}
                />
              </label>
              <label>
                Maximum seats
                <input
                  inputMode="numeric"
                  value={maxDraft}
                  placeholder="Unverified"
                  onChange={(event) => setMaxDraft(event.target.value)}
                />
              </label>
              <button type="button" disabled={!serviceRow} onClick={setCapacity}>Set capacity</button>
              {!serviceRow && <p>Not in the service book. Seats stay unverified.</p>}
              <label>
                Area
                <select value={selected.zone} onChange={(event) => patch({ zone: event.target.value })}>
                  {ZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
                </select>
              </label>
              <label>
                Width
                <input inputMode="decimal" value={selected.w} onChange={(event) => patch({ w: Number(event.target.value) })} />
              </label>
              <label>
                Height
                <input inputMode="decimal" value={selected.h} onChange={(event) => patch({ h: Number(event.target.value) })} />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={selected.locked === true}
                  onChange={(event) => patch({ locked: event.target.checked })}
                />
                Lock position
              </label>
              <button type="button" onClick={() => patch({ rotation: ((Number(selected.rotation) || 0) + 90) % 360 })}>Rotate</button>
              <button
                type="button"
                onClick={() => apply(alignTables(document, layout.id, [...new Set([selected.id, ...pickedIds])], "left"))}
              >
                Align left
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={pickedIds.includes(selected.id)}
                  onChange={(event) => setPickedIds((ids) => (
                    event.target.checked ? [...ids, selected.id] : ids.filter((id) => id !== selected.id)
                  ))}
                />
                Include in multi-select
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={serviceRow ? serviceRow.active !== false && !serviceRow.removed : selected.active !== false}
                  disabled={Boolean(lock)}
                  onChange={(event) => toggleActive(event.target.checked)}
                />
                Active
              </label>
              {lock && <p>Table {selected.label} is {lock}. Number, active state, and delete stay locked.</p>}
              <button type="button" disabled={Boolean(lock)} onClick={retire}>Delete table</button>
              <button
                type="button"
                onClick={() => apply(addCombination(document, layout.id, [selected.id, layout.tables.find((row) => row.id !== selected.id)?.id].filter(Boolean), `${selected.label} pair`))}
              >
                Save combination with the next table
              </button>
              {layout.combinations.length > 0 && (
                <ul>
                  {layout.combinations.map((combo) => <li key={combo.id}>{combo.name}</li>)}
                </ul>
              )}
              <p>This combination is saved on the layout. Combine the open session from the host desk to hold the tables.</p>
            </form>
          )}
          <details>
            <summary>Published versions and history</summary>
          <h2>Published versions</h2>
          {(document.versions || []).length === 0 && <p>No published version yet.</p>}
          <ul>
            {(document.versions || []).map((version) => (
              <li key={version.id}>
                <button type="button" onClick={() => apply(restoreLayoutVersion(document, version.id))}>
                  Restore {version.id}
                </button>
              </li>
            ))}
          </ul>
          <h2>Layout audit</h2>
          <ul>
            {document.audit.slice(-6).reverse().map((entry) => (
              <li key={`${entry.at}-${entry.action}`}>{entry.action} · {entry.entityId}</li>
            ))}
          </ul>
          </details>
        </aside>
      </div>
    </div>
  );
}

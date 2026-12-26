import React, { useEffect, useMemo, useRef, useState } from "react";
import { guestName, reservationByTable, tableStatusLabel } from "./serviceShared";
import { floorPhase } from "./seatingAdvice";
import { KHOBAR_ZONES, clampZoom, placedTables } from "../layouts/khobarFloor";
import { nudgePosition } from "./floorLayout";
import { WORLD_HEIGHT, WORLD_WIDTH, separateTableTargets, tableFootprint, tableKey } from "./floorHitTargets";
import { moveZone, moveZoneSegment, moveZoneVertex } from "./floorGeometry";
import { firstGuestName, guestLabelHits, pointInPolygon, rectsOverlap, shortGuestName, shorterGuestName, tinyGuestName } from "./guestLabelFit";

export function capturePointer(target, pointerId) {
  try {
    target?.setPointerCapture?.(pointerId);
  } catch {
    // The pointer can already be gone. Drag tracking continues from pointermove.
  }
}

export default function FloorCanvas({
  state,
  tables,
  visibleLabels = null,
  areas = [],
  onMoveArea,
  selectedLabel,
  onSelect,
  onMove,
  showGrid = false,
  showInactive = false,
  hotLabel = null,
  pickedLabels = [],
  combinePick = false,
  onPullGuest,
  onResize,
  initialFit = false,
  outline = null,
  reference = null,
  drawMode = false,
  onPlanPoint = null,
  wallEdit = false,
  zones = null,
  selectedZoneId = null,
  onSelectZone = null,
  onZones = null,
  onMarquee = null,
  multiSelect = false,
}) {
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [marquee, setMarquee] = useState(null);
  const drag = useRef(null);
  const viewportRef = useRef(null);
  const pointers = useRef(new Map());
  const pinch = useRef(null);
  const pinched = useRef(new Set());

  function fitFloor() {
    const node = viewportRef.current;
    if (!node || node.clientWidth < 40 || node.clientHeight < 40) return;
    const widthScale = node.clientWidth / WORLD_WIDTH;
    const heightScale = node.clientHeight / WORLD_HEIGHT;
    // Opening view and Fit floor both keep every table inside the canvas.
    // Closer views stay on pinch zoom, which does not change the fitted scale.
    const scale = clampZoom(Math.min(widthScale, heightScale) * 0.99);
    setView({
      x: (node.clientWidth - WORLD_WIDTH * scale) / 2,
      y: (node.clientHeight - WORLD_HEIGHT * scale) / 2,
      scale,
    });
  }

  useEffect(() => {
    if (!initialFit || !viewportRef.current) return undefined;
    const fitService = () => fitFloor();
    fitService();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(fitService);
    observer.observe(viewportRef.current);
    return () => observer.disconnect();
  }, [initialFit]);

  const source = tables ?? placedTables({});
  const placed = source.filter((table) => showInactive || (table.active !== false && !table.removed));
  const placedSignature = placed.map((table) => `${tableKey(table)}@${table.x},${table.y},${table.w},${table.h},${table.rotation}`).join("|");
  useEffect(() => {
    const world = viewportRef.current?.querySelector(".kh-world");
    if (!world) return undefined;
    const frame = window.requestAnimationFrame(() => {
      placeGuestLabels(world);
      placeZoneTitles(world);
      placeGuestLabels(world);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view.x, view.y, view.scale, selectedLabel, state, placedSignature]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature captures every field the separation reads
  const targets = useMemo(() => separateTableTargets(placed), [placedSignature]);
  const visible = visibleLabels ? placed.filter((row) => visibleLabels.has(String(row.label))) : placed;
  const tethered = visible.filter((table) => targets.get(tableKey(table))?.displaced);

  function worldPoint(event) {
    const world = viewportRef.current?.querySelector(".kh-world");
    const rect = world?.getBoundingClientRect();
    if (!rect?.width || !rect?.height) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    };
  }

  function gesture() {
    const [a, b] = pointers.current.values();
    const rect = viewportRef.current.getBoundingClientRect();
    return {
      x: (a.x + b.x) / 2 - rect.left,
      y: (a.y + b.y) / 2 - rect.top,
      distance: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }

  function trackPointer(event) {
    if (!pointers.current.size) pinched.current.clear();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2) {
      for (const id of pointers.current.keys()) pinched.current.add(id);
      pinch.current = { ...gesture(), view };
      drag.current = null;
      setMarquee(null);
      event.stopPropagation();
      capturePointer(event.currentTarget, event.pointerId);
    }
  }

  function trackMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!pinched.current.has(event.pointerId)) return;
    event.stopPropagation();
    const start = pinch.current;
    if (!start || !start.distance || pointers.current.size !== 2) return;
    const next = gesture();
    const scale = clampZoom(start.view.scale * next.distance / start.distance);
    const ratio = scale / start.view.scale;
    setView({
      scale,
      x: next.x - (start.x - start.view.x) * ratio,
      y: next.y - (start.y - start.view.y) * ratio,
    });
  }

  function releasePointer(event) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pinched.current.has(event.pointerId)) event.stopPropagation();
  }

  function backgroundDown(event) {
    if (event.target.closest?.(".kh-table, .kh-vertex, .kh-area")) return;
    const point = worldPoint(event);
    if ((multiSelect || event.shiftKey) && onMarquee && point) {
      drag.current = { kind: "marquee", pointerId: event.pointerId, start: point };
      setMarquee({ x: point.x, y: point.y, w: 0, h: 0 });
      capturePointer(event.currentTarget, event.pointerId);
      return;
    }
    if (event.target !== event.currentTarget && !event.target.closest?.(".kh-zones, .kh-world")) return;
    drag.current = { kind: "pan", pointerId: event.pointerId, x: event.clientX, y: event.clientY, view };
    capturePointer(event.currentTarget, event.pointerId);
  }

  function backgroundMove(event) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.kind === "marquee") {
      const point = worldPoint(event);
      if (!point) return;
      setMarquee({
        x: Math.min(active.start.x, point.x),
        y: Math.min(active.start.y, point.y),
        w: Math.abs(point.x - active.start.x),
        h: Math.abs(point.y - active.start.y),
      });
      return;
    }
    if (active.kind !== "pan") return;
    setView({
      ...active.view,
      x: active.view.x + (event.clientX - active.x),
      y: active.view.y + (event.clientY - active.y),
    });
  }

  function backgroundUp(event) {
    const active = drag.current;
    if (active?.kind === "marquee" && active.pointerId === event.pointerId) {
      const point = worldPoint(event) || active.start;
      const box = {
        x: Math.min(active.start.x, point.x),
        y: Math.min(active.start.y, point.y),
        w: Math.abs(point.x - active.start.x),
        h: Math.abs(point.y - active.start.y),
      };
      const labels = placed.filter((table) => (
        Number(table.x) >= box.x && Number(table.x) <= box.x + box.w
        && Number(table.y) >= box.y && Number(table.y) <= box.y + box.h
      )).map((table) => table.label);
      if (labels.length) onMarquee(labels);
      setMarquee(null);
      drag.current = null;
      return;
    }
    if (active?.kind === "pan" && active.pointerId === event.pointerId) drag.current = null;
  }

  return (
    <div className="kh-floor-wrap">
      <div className="kh-zoom">
        <button type="button" aria-label="Fit floor" onClick={() => fitFloor()}>Fit floor</button>
      </div>
      <div
        ref={viewportRef}
        className="kh-viewport"
        role="application"
        aria-label="Floor canvas"
        onPointerDownCapture={trackPointer}
        onPointerMoveCapture={trackMove}
        onClickCapture={(event) => {
          if (event.detail && pinched.current.size) event.stopPropagation();
        }}
        onPointerUpCapture={releasePointer}
        onPointerCancelCapture={releasePointer}
        onPointerDown={backgroundDown}
        onPointerMove={backgroundMove}
        onPointerUp={backgroundUp}
        onPointerCancel={() => { drag.current = null; setMarquee(null); }}
      >
        <div
          className={showGrid ? "kh-world kh-grid" : "kh-world"}
          data-scale={view.scale}
          data-detail={view.scale >= 0.45 ? "1" : "0"}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, "--kh-scale": String(view.scale) }}
          onPointerDown={(event) => {
            if (!drawMode || !onPlanPoint || event.target !== event.currentTarget) return;
            const rect = event.currentTarget.getBoundingClientRect();
            onPlanPoint({
              x: ((event.clientX - rect.left) / rect.width) * 100,
              y: ((event.clientY - rect.top) / rect.height) * 100,
            });
          }}
        >
          {zones?.length ? (
            wallEdit ? (
              <EditableWalls
                zones={zones}
                selectedZoneId={selectedZoneId}
                onSelectZone={onSelectZone}
                onZones={onZones}
              />
            ) : (
              <svg className="kh-zones" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
                {zones.map((zone) => (
                  <polygon key={zone.id} data-zone={zone.id} points={zone.points.map((point) => `${point.x},${point.y}`).join(" ")} />
                ))}
                {zones.map((zone) => {
                  const anchor = zoneTitleAnchor(zone);
                  return <text key={`${zone.id}-label`} data-zone={zone.id} x={anchor.x} y={anchor.y}>{zone.name}</text>;
                })}
              </svg>
            )
          ) : (
            <svg className="kh-zones" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {KHOBAR_ZONES.map((zone) => (
                <polygon key={zone.id} data-zone={zone.id} points={zone.points} />
              ))}
              {KHOBAR_ZONES.map((zone) => (
                <text key={`${zone.id}-label`} data-zone={zone.id} x={zone.labelX} y={zone.labelY}>{zone.name}</text>
              ))}
            </svg>
          )}
          {reference?.dataUrl && !reference.hidden && (
            <img
              className="kh-reference"
              alt=""
              src={reference.dataUrl}
              style={{
                left: `${reference.x || 0}%`,
                top: `${reference.y || 0}%`,
                width: `${Math.max(10, (reference.scale || 1) * 40)}%`,
                opacity: reference.opacity ?? 0.4,
                transform: `rotate(${reference.rotation || 0}deg)`,
              }}
            />
          )}
          {outline?.points?.length > 0 && (
            <svg className="kh-outline" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              <polyline
                points={outline.points.map((point) => `${point.x},${point.y}`).join(" ")}
                fill={outline.closed ? "rgba(47, 107, 79, 0.16)" : "none"}
                stroke="#d7c4a3"
                strokeWidth="0.6"
              />
              {outline.closed && <polygon points={outline.points.map((point) => `${point.x},${point.y}`).join(" ")} />}
            </svg>
          )}
          {areas.map((area) => (
            <AreaBox key={area.id} area={area} onMove={onMoveArea} />
          ))}
          {tethered.length > 0 && (
            <svg className="kh-tethers" viewBox={`0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`} aria-hidden="true">
              {tethered.map((table) => {
                const target = targets.get(tableKey(table));
                return (
                  <g key={tableKey(table)}>
                    <line x1={target.anchorX} y1={target.anchorY} x2={target.x} y2={target.y} />
                    <circle cx={target.anchorX} cy={target.anchorY} r="3" />
                  </g>
                );
              })}
            </svg>
          )}
          {visible.map((table) => (
            <MapTable
              key={table.id || table.label}
              state={state}
              table={table}
              target={targets.get(tableKey(table)) || null}
              hitSize={hitSizeFor(table, targets, view.scale)}
              pressed={selectedLabel === table.label}
              onSelect={onSelect}
              onMove={onMove}
              hot={hotLabel === table.label}
              picked={pickedLabels.includes(table.label)}
              combinePick={combinePick}
              onPullGuest={onPullGuest}
              onResize={onResize}
              compactLabel={view.scale < 0.85}
            />
          ))}
          {marquee && (
            <div
              className="kh-marquee"
              style={{ left: `${marquee.x}%`, top: `${marquee.y}%`, width: `${marquee.w}%`, height: `${marquee.h}%` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function EditableWalls({ zones, selectedZoneId, onSelectZone, onZones }) {
  const drag = useRef(null);
  function pointOf(event) {
    const svg = event.currentTarget.ownerSVGElement || event.currentTarget;
    const rect = svg.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    };
  }
  return (
    <svg className="kh-zones kh-zones-edit" viewBox="0 0 100 100">
      {zones.map((zone) => (
        <polygon
          key={zone.id}
          points={zone.points.map((point) => `${point.x},${point.y}`).join(" ")}
          className={zone.id === selectedZoneId ? "is-selected" : undefined}
          onPointerDown={(event) => {
            event.stopPropagation();
            onSelectZone?.(zone.id);
            const start = pointOf(event);
            drag.current = { kind: "zone", id: zone.id, pointerId: event.pointerId, start, zones };
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (!active || active.kind !== "zone" || active.pointerId !== event.pointerId) return;
            const point = pointOf(event);
            onZones?.(moveZone(active.zones, active.id, point.x - active.start.x, point.y - active.start.y), false);
          }}
          onPointerUp={(event) => {
            const active = drag.current;
            if (!active || active.kind !== "zone" || active.pointerId !== event.pointerId) return;
            const point = pointOf(event);
            onZones?.(moveZone(active.zones, active.id, point.x - active.start.x, point.y - active.start.y), true);
            drag.current = null;
          }}
        />
      ))}
      {zones.filter((zone) => zone.id === selectedZoneId).flatMap((zone) => zone.points.map((point, index) => {
        const next = zone.points[(index + 1) % zone.points.length];
        return (
          <g key={`${zone.id}-edge-${index}`}>
            <line
              x1={point.x}
              y1={point.y}
              x2={next.x}
              y2={next.y}
              stroke="rgba(215,196,163,0.35)"
              strokeWidth="2.2"
              pointerEvents="stroke"
            />
            <circle
              className="kh-vertex"
              role="button"
              aria-label={`Move wall segment ${index + 1}`}
              cx={(point.x + next.x) / 2}
              cy={(point.y + next.y) / 2}
              r="1.6"
              onPointerDown={(event) => {
                event.stopPropagation();
                const start = pointOf(event);
                drag.current = { kind: "edge", id: zone.id, index, pointerId: event.pointerId, start, zones };
                capturePointer(event.currentTarget, event.pointerId);
              }}
              onPointerMove={(event) => {
                const active = drag.current;
                if (!active || active.kind !== "edge" || active.pointerId !== event.pointerId) return;
                const pointNow = pointOf(event);
                onZones?.(moveZoneSegment(active.zones, active.id, active.index, pointNow.x - active.start.x, pointNow.y - active.start.y), false);
              }}
              onPointerUp={(event) => {
                const active = drag.current;
                if (!active || active.kind !== "edge" || active.pointerId !== event.pointerId) return;
                const pointNow = pointOf(event);
                onZones?.(moveZoneSegment(active.zones, active.id, active.index, pointNow.x - active.start.x, pointNow.y - active.start.y), true);
                drag.current = null;
              }}
            />
          </g>
        );
      }))}
      {zones.filter((zone) => zone.id === selectedZoneId).flatMap((zone) => zone.points.map((point, index) => (
        <circle
          key={`${zone.id}-${index}`}
          className="kh-vertex"
          role="button"
          aria-label={`Corner ${index + 1}`}
          cx={point.x}
          cy={point.y}
          r="1.4"
          onPointerDown={(event) => {
            event.stopPropagation();
            drag.current = { kind: "vertex", id: zone.id, index, pointerId: event.pointerId, zones };
            capturePointer(event.currentTarget, event.pointerId);
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (!active || active.kind !== "vertex" || active.pointerId !== event.pointerId) return;
            const svg = event.currentTarget.ownerSVGElement;
            const rect = svg.getBoundingClientRect();
            const next = {
              x: ((event.clientX - rect.left) / rect.width) * 100,
              y: ((event.clientY - rect.top) / rect.height) * 100,
            };
            onZones?.(moveZoneVertex(active.zones, active.id, active.index, next), false);
          }}
          onPointerUp={(event) => {
            const active = drag.current;
            if (!active || active.pointerId !== event.pointerId) return;
            const svg = event.currentTarget.ownerSVGElement;
            const rect = svg.getBoundingClientRect();
            onZones?.(moveZoneVertex(active.zones, active.id, active.index, {
              x: ((event.clientX - rect.left) / rect.width) * 100,
              y: ((event.clientY - rect.top) / rect.height) * 100,
            }), true);
            drag.current = null;
          }}
        />
      )))}
    </svg>
  );
}

function AreaBox({ area, onMove }) {
  const drag = useRef(null);
  function pointerDown(event) {
    if (!onMove) return;
    event.stopPropagation();
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, pos: { x: area.x, y: area.y } };
    capturePointer(event.currentTarget, event.pointerId);
  }
  function pointerMove(event) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId || !onMove) return;
    const parent = event.currentTarget.offsetParent;
    const width = parent?.getBoundingClientRect().width || parent?.clientWidth || 1;
    const height = parent?.getBoundingClientRect().height || parent?.clientHeight || 1;
    const dx = ((event.clientX - active.x) / width) * 100;
    const dy = ((event.clientY - active.y) / height) * 100;
    if (Math.abs(dx) + Math.abs(dy) < 0.8) return;
    onMove(area.id, { x: active.pos.x + dx, y: active.pos.y + dy });
  }
  function pointerUp(event) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }
  return (
    <div
      className="kh-area"
      role="group"
      aria-label={area.label}
      style={{ left: `${area.x}%`, top: `${area.y}%`, width: `${area.w}%`, height: `${area.h}%` }}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
    >
      <span>{area.label}</span>
      {onMove && (
        <button
          type="button"
          className="kh-handle"
          aria-label={`Resize ${area.label}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onMove(area.id, { w: Number(area.w) + 4, h: Number(area.h) + 3 });
          }}
        />
      )}
    </div>
  );
}

function seatedElapsed(seatedAt) {
  const at = Date.parse(seatedAt || "");
  if (!Number.isFinite(at)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function seatText(service) {
  if (!service || service.capacity !== "verified" || !Number.isFinite(service.maxSeats)) return "Seats unverified";
  return `${service.minSeats} to ${service.maxSeats} seats`;
}

function hitSizeFor(table, targets, scale) {
  const target = targets.get(tableKey(table));
  if (!target) return null;
  let nearest = Infinity;
  targets.forEach((other, key) => {
    if (key === tableKey(table)) return;
    nearest = Math.min(nearest, Math.hypot(other.x - target.x, other.y - target.y));
  });
  const footprint = tableFootprint(table);
  const wanted = 44 / Math.max(Number(scale) || 0.2, 0.2);
  const cap = Number.isFinite(nearest) ? Math.max(footprint.w, footprint.h, nearest - 2) : wanted;
  return Math.round(Math.min(wanted, cap));
}

function setGuestLabelText(label, form) {
  const text = form === "tiny" ? label.dataset.tiny : form === "shorter" ? label.dataset.shorter : form === "short" ? label.dataset.short : label.dataset.full;
  if (text && label.childNodes[0]) label.childNodes[0].textContent = text;
}

function zonePoints(zone) {
  if (Array.isArray(zone?.points)) return zone.points;
  return String(zone?.points || "").trim().split(/\s+/).filter(Boolean).map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return { x, y };
  });
}

function zoneTitleAnchor(zone) {
  if (Number.isFinite(Number(zone?.labelX)) && Number.isFinite(Number(zone?.labelY))) {
    return { x: Number(zone.labelX), y: Number(zone.labelY) };
  }
  const points = zonePoints(zone);
  return { x: (points[0]?.x || 0) + 1, y: (points[0]?.y || 0) + 2 };
}

function readZoneShapes(world) {
  return [...world.querySelectorAll(".kh-zones polygon")].map((polygon) => ({
    id: polygon.getAttribute("data-zone"),
    points: String(polygon.getAttribute("points") || "").trim().split(/\s+/).filter(Boolean).map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      return { x, y };
    }),
  })).filter((zone) => zone.points.length >= 3);
}

function placeZoneTitles(world) {
  const tables = [...world.querySelectorAll(".kh-table")];
  const worldRect = world.getBoundingClientRect();
  if (!worldRect.width || !worldRect.height) return;
  const shapes = readZoneShapes(world);
  world.querySelectorAll(".kh-zones text").forEach((title) => {
    const shape = shapes.find((zone) => zone.id === title.getAttribute("data-zone"));
    if (!shape) return;
    const origin = { x: Number(title.getAttribute("x")), y: Number(title.getAttribute("y")) };
    const candidates = [origin];
    const nearby = [];
    for (let y = 4; y <= 96; y += 2) {
      for (let x = 4; x <= 96; x += 2) {
        if (pointInPolygon(x, y, shape.points)) nearby.push({ x, y });
      }
    }
    nearby.sort((left, right) => Math.hypot(left.x - origin.x, left.y - origin.y) - Math.hypot(right.x - origin.x, right.y - origin.y));
    candidates.push(...nearby);
    const fits = (point) => {
      title.setAttribute("x", String(point.x));
      title.setAttribute("y", String(point.y));
      const box = title.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return false;
      const corners = [
        [box.left + 1, box.top + 1],
        [box.right - 1, box.top + 1],
        [box.left + 1, box.bottom - 1],
        [box.right - 1, box.bottom - 1],
      ];
      const inside = corners.every(([clientX, clientY]) => pointInPolygon(
        ((clientX - worldRect.left) / worldRect.width) * 100,
        ((clientY - worldRect.top) / worldRect.height) * 100,
        shape.points,
      ));
      const hitsTable = tables.some((table) => rectsOverlap(box, table.getBoundingClientRect(), 1));
      const hitsLabel = [...world.querySelectorAll(".kh-guest")].some((label) => (
        getComputedStyle(label).visibility !== "hidden" && rectsOverlap(box, label.getBoundingClientRect(), 1)
      ));
      return inside && !hitsTable && !hitsLabel;
    };
    const chosen = candidates.find((point) => fits(point)) || origin;
    title.setAttribute("x", String(chosen.x));
    title.setAttribute("y", String(chosen.y));
  });
}

function placeGuestLabels(world) {
  const labels = [...world.querySelectorAll(".kh-guest")];
  const tables = [...world.querySelectorAll(".kh-table")];
  const zones = [...world.querySelectorAll(".kh-zones text")];
  const shapes = readZoneShapes(world);
  const worldRect = world.getBoundingClientRect();
  const places = ["below", "above", "left", "right", "right-low", "left-low", "below-right", "below-left", "above-right", "above-left"];
  labels.forEach((label) => {
    label.dataset.collide = "";
    label.dataset.place = "below";
    setGuestLabelText(label, "full");
  });
  const ordered = [...labels].sort((a, b) => {
    const rank = (label) => (label.closest(".kh-table")?.getAttribute("aria-pressed") === "true" ? 0 : 1);
    return rank(a) - rank(b);
  });
  const kept = [];
  for (const label of ordered) {
    const own = label.closest(".kh-table");
    const fits = (place, form) => {
      setGuestLabelText(label, form);
      label.dataset.place = place;
      return !guestLabelHits(label.getBoundingClientRect(), own, tables, kept, zones, shapes, worldRect);
    };
    const placed = places.some((place) => fits(place, "full"))
      || (label.dataset.short !== label.dataset.full && places.some((place) => fits(place, "short")))
      || (label.dataset.shorter !== label.dataset.short && places.some((place) => fits(place, "shorter")))
      || (label.dataset.tiny !== label.dataset.shorter && places.some((place) => fits(place, "tiny")));
    if (placed) {
      label.dataset.collide = "";
      kept.push(label);
    } else {
      setGuestLabelText(label, "full");
      label.dataset.place = "below";
      label.dataset.collide = "1";
    }
  }
}

function MapTable({ state, table, target, hitSize, pressed, onSelect, onMove, hot, picked, combinePick, onPullGuest, onResize, compactLabel = false }) {
  const drag = useRef(null);
  const service = state.tables.find((row) => row.id === table.id)
    || state.tables.find((row) => row.label === table.label && !String(table.id || "").startsWith("layout-"))
    || null;
  const reservation = service ? reservationByTable(state, service.id) : null;
  const seated = Boolean(reservation && service.status !== "open");
  const phase = service ? floorPhase(service, state.reservations || []) : "";
  const session = service?.sessionId ? (state.sessions || []).find((row) => row.id === service.sessionId) : null;
  const elapsed = seatedElapsed(session?.seatedAt);
  const status = service ? (service.status === "open" ? "Available" : tableStatusLabel(service.status)) : "Map only";
  const linkedLabels = service?.sessionId
    ? state.tables
      .filter((row) => row.sessionId === service.sessionId && row.id !== service.id && !row.removed)
      .map((row) => row.label)
    : [];
  const combinedWith = service?.combinedWith
    ? state.tables.find((row) => row.id === service.combinedWith)?.label
    : null;

  const footprint = tableFootprint(table);

  function commit(next, done = false) {
    if (next && onMove) onMove(table.label, { ...next, commit: done });
  }

  function pointerDown(event) {
    event.stopPropagation();
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pos: { x: table.x, y: table.y },
      moved: false,
    };
    capturePointer(event.currentTarget, event.pointerId);
  }

  function pointerMove(event) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const parent = event.currentTarget.offsetParent;
    const width = parent?.getBoundingClientRect().width || parent?.clientWidth || 1;
    const height = parent?.getBoundingClientRect().height || parent?.clientHeight || 1;
    const dx = ((event.clientX - active.x) / width) * 100;
    const dy = ((event.clientY - active.y) / height) * 100;
    if (Math.abs(dx) + Math.abs(dy) < 0.8) return;
    active.moved = true;
    commit({ x: active.pos.x + dx, y: active.pos.y + dy }, false);
  }

  function pointerUp(event) {
    const active = drag.current;
    if (active?.pointerId === event.pointerId) {
      if (active.moved && onMove) {
        const parent = event.currentTarget.offsetParent;
        const width = parent?.getBoundingClientRect().width || parent?.clientWidth || 1;
        const height = parent?.getBoundingClientRect().height || parent?.clientHeight || 1;
        const dx = ((event.clientX - active.x) / width) * 100;
        const dy = ((event.clientY - active.y) / height) * 100;
        commit({ x: active.pos.x + dx, y: active.pos.y + dy }, true);
      } else if (!onMove && active.moved && onPullGuest) onPullGuest(table.label, event.clientX, event.clientY);
      drag.current = null;
    }
  }

  function onKeyDown(event) {
    if (!onMove) return;
    const next = nudgePosition({ x: table.x, y: table.y }, event.key);
    if (!next) return;
    event.preventDefault();
    commit(next, true);
  }

  return (
    <button
      type="button"
      className={`kh-table kh-${table.shape}${service?.active === false || service?.removed || table.removed ? " kh-inactive" : ""}${hot ? " kh-hot" : ""}${picked && combinePick ? " kh-combine-pick" : ""}${picked && !combinePick ? " kh-pick" : ""}`}
      data-status={service ? service.status : "map"}
      data-phase={phase || undefined}
      data-label={table.label}
      data-zone={table.zone}
      data-x={table.x}
      data-y={table.y}
      data-displaced={target?.displaced ? "true" : undefined}
      data-session={service?.sessionId || ""}
      data-combined-with={combinedWith || linkedLabels.join(",") || ""}
      data-service={service ? "true" : "false"}
      aria-pressed={pressed}
      aria-label={[
        `Table ${table.label}`,
        status,
        seated ? guestName(state, reservation.guestId) : null,
        linkedLabels.length ? `Linked with ${linkedLabels.join(", ")}` : null,
        combinedWith ? `Combined with ${combinedWith}` : null,
        picked && combinePick ? "Selected" : null,
      ].filter(Boolean).join(". ")}
      style={{ left: target ? `${(target.x / WORLD_WIDTH) * 100}%` : `${table.x}%`, top: target ? `${(target.y / WORLD_HEIGHT) * 100}%` : `${table.y}%`, width: `${footprint.w}px`, height: `${footprint.h}px`, minHeight: `${footprint.h}px`, transform: `translate(-50%, -50%) rotate(${Number(table.rotation) || 0}deg)`, "--kh-hit": hitSize ? `${hitSize}px` : undefined }}
      onClick={(event) => onSelect(table.label, event)}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onKeyDown={onKeyDown}
    >
      <span className="kh-upright" style={{ transform: `rotate(${-(Number(table.rotation) || 0)}deg)` }}>
      <span className="kh-num">{table.label}</span>
      {picked && combinePick ? <span className="kh-check" aria-hidden="true">✓</span> : null}
      {seated && (
        <span
          className="kh-guest"
          data-place="below"
          data-full={compactLabel ? firstGuestName(guestName(state, reservation.guestId)) : guestName(state, reservation.guestId)}
          data-short={shortGuestName(guestName(state, reservation.guestId))}
          data-shorter={shorterGuestName(guestName(state, reservation.guestId))}
          data-tiny={tinyGuestName(guestName(state, reservation.guestId))}
        >
          {compactLabel ? firstGuestName(guestName(state, reservation.guestId)) : guestName(state, reservation.guestId)}
          {!compactLabel && (
            <small>
              {reservation.partySize} guests
              {elapsed ? ` · ${elapsed}` : ""}
            </small>
          )}
        </span>
      )}
      </span>
      {onResize && (
        <span
          className="kh-handle"
          aria-hidden="true"
          onPointerDown={(event) => {
            event.stopPropagation();
            event.preventDefault();
            const start = { x: event.clientX, y: event.clientY, w: table.w || 4.8, h: table.h || 4.4, pointerId: event.pointerId };
            function move(next) {
              if (next.pointerId !== start.pointerId) return;
              onResize(table.label, {
                w: Math.max(3, Math.round((start.w + (next.clientX - start.x) / 12) * 10) / 10),
                h: Math.max(3, Math.round((start.h + (next.clientY - start.y) / 12) * 10) / 10),
              });
            }
            function up(next) {
              move(next);
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
            }
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
        />
      )}
      <span className="svc-sr">Table {table.label} {status}</span>
      <span className="svc-sr">{seatText(service)}</span>
      <span className="svc-sr">{seated ? guestName(state, reservation.guestId) : "No guest"}</span>
      {seated && <span className="svc-sr">{reservation.partySize} covers</span>}
    </button>
  );
}

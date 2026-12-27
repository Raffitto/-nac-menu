import React, { useMemo, useRef } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import {
  containerDndId,
  itemDndId,
  parseItemDndId,
  parseSectionDndId,
  sectionDndId,
} from "../lib/menuManagerOrdering";
import {
  classifyTouchRelease,
  pointerMovedBeyond,
  touchMovedOrScrolled,
  TOUCH_SELECT_HOLD_MS,
} from "./menuInteraction/touchSelectGesture";

function pointFromEvent(event) {
  const src = event?.nativeEvent || event || {};
  return {
    x: Number(src.clientX ?? event?.clientX ?? 0),
    y: Number(src.clientY ?? event?.clientY ?? 0),
  };
}

function collisionDetection(args) {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length) return pointerHits;
  const rectHits = rectIntersection(args);
  if (rectHits.length) return rectHits;
  return closestCenter(args);
}

/**
 * fluid=true lowers activation friction after multi-select / coarse-pointer
 * selection without requiring a visible Arrange mode.
 */
export function useMenuManagerDndSensors({ fluid = false } = {}) {
  return useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: fluid ? 4 : 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: fluid ? 180 : 280, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
}

function useTouchSelectHandlers({
  enabled,
  selectionMode,
  onOpen,
  onLongPressSelect,
}) {
  const startRef = useRef(null);
  const timerRef = useRef(null);
  const movedRef = useRef(false);
  const cancelledRef = useRef(false);
  const longPressRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  if (!enabled) return null;

  return {
    onPointerDown: (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (event.target?.closest?.(".mm-item-drag-handle, .mm-item-card-actions, button, a, input")) {
        cancelledRef.current = true;
        return;
      }
      startRef.current = pointFromEvent(event);
      movedRef.current = false;
      cancelledRef.current = false;
      longPressRef.current = false;
      clearTimer();
      timerRef.current = setTimeout(() => {
        if (movedRef.current || cancelledRef.current) return;
        longPressRef.current = true;
        onLongPressSelect?.(event);
      }, TOUCH_SELECT_HOLD_MS);
    },
    onPointerMove: (event) => {
      if (!startRef.current) return;
      if (touchMovedOrScrolled(startRef.current, pointFromEvent(event))) {
        movedRef.current = true;
        clearTimer();
      }
    },
    onPointerUp: (event) => {
      if (startRef.current && touchMovedOrScrolled(startRef.current, pointFromEvent(event))) {
        movedRef.current = true;
      }
      clearTimer();
    },
    onPointerCancel: () => {
      cancelledRef.current = true;
      clearTimer();
    },
    onClick: (event) => {
      const action = classifyTouchRelease({
        moved: movedRef.current,
        cancelled: cancelledRef.current,
        longPressFired: longPressRef.current,
      });
      startRef.current = null;
      if (action !== "open") return;
      if (selectionMode) {
        onLongPressSelect?.(event);
        return;
      }
      onOpen?.();
    },
  };
}

export function SectionFrame({
  sectionId,
  dndEnabled = true,
  className = "",
  children,
  header,
  label = "",
}) {
  if (!dndEnabled) {
    return (
      <div className={`mm-section ${className}`} data-testid={`sortable-section-${sectionId}`}>
        {header}
        {children}
      </div>
    );
  }
  return (
    <SortableSectionShell
      sectionId={sectionId}
      className={className}
      header={header}
      label={label}
    >
      {children}
    </SortableSectionShell>
  );
}

export function ItemFrame({
  itemId,
  sectionId,
  dndEnabled = true,
  className = "",
  label = "",
  selected = false,
  touchSelect = false,
  selectionMode = false,
  onOpen,
  onSelectClick,
  onLongPressSelect,
  onContextMenu,
  children,
}) {
  if (!dndEnabled) {
    return (
      <FilteredItemCard
        itemId={itemId}
        className={className}
        selected={selected}
        touchSelect={touchSelect}
        selectionMode={selectionMode}
        onOpen={onOpen}
        onSelectClick={onSelectClick}
        onLongPressSelect={onLongPressSelect}
        onContextMenu={onContextMenu}
      >
        {children}
      </FilteredItemCard>
    );
  }
  return (
    <SortableItemShell
      itemId={itemId}
      sectionId={sectionId}
      className={className}
      label={label}
      selected={selected}
      touchSelect={touchSelect}
      selectionMode={selectionMode}
      onOpen={onOpen}
      onSelectClick={onSelectClick}
      onLongPressSelect={onLongPressSelect}
      onContextMenu={onContextMenu}
    >
      {children}
    </SortableItemShell>
  );
}

function FilteredItemCard({
  itemId,
  className = "",
  selected = false,
  touchSelect = false,
  selectionMode = false,
  onOpen,
  onSelectClick,
  onLongPressSelect,
  onContextMenu,
  children,
}) {
  const touchHandlers = useTouchSelectHandlers({
    enabled: touchSelect,
    selectionMode,
    onOpen,
    onLongPressSelect,
  });

  return (
    <div
      className={`mm-item-card ${className} ${selected ? "is-selected" : ""}`}
      data-testid={`sortable-item-${itemId}`}
      {...(touchHandlers || {
        onClick: (event) => {
          if (onSelectClick) onSelectClick(event);
          else onOpen?.();
        },
      })}
      onContextMenu={onContextMenu}
    >
      {children}
    </div>
  );
}

function SortableSectionShell({
  sectionId,
  disabled = false,
  className = "",
  children,
  header,
  label = "",
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({
    id: sectionDndId(sectionId),
    disabled,
    data: { type: "section", sectionId, label },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`mm-section ${className} ${isDragging ? "mm-section--dragging" : ""} ${isOver ? "mm-section--drop-target" : ""}`}
      data-testid={`sortable-section-${sectionId}`}
    >
      <div className={`mm-section-header-shell ${disabled ? "is-disabled" : ""}`}>
        {!disabled && (
          <button
            type="button"
            className="mm-section-drag-handle"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder section"
            title="Drag to reorder section"
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical size={16} aria-hidden="true" />
          </button>
        )}
        <div className="mm-section-header-main">{header}</div>
      </div>
      {children}
    </div>
  );
}

function SortableItemShell({
  itemId,
  sectionId,
  disabled = false,
  className = "",
  label = "",
  selected = false,
  touchSelect = false,
  selectionMode = false,
  onOpen,
  onSelectClick,
  onLongPressSelect,
  onContextMenu,
  children,
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: itemDndId(itemId),
    disabled,
    data: { type: "item", itemId, sectionId, label },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  const touchHandlers = useTouchSelectHandlers({
    enabled: touchSelect,
    selectionMode,
    onOpen,
    onLongPressSelect,
  });

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`mm-item-card mm-item-card--sortable ${className} ${isDragging ? "mm-item-card--dragging" : ""} ${selected ? "is-selected" : ""} ${disabled ? "mm-item-card--dnd-disabled" : ""}`}
      data-testid={`sortable-item-${itemId}`}
      aria-selected={selected}
      {...(touchHandlers || {
        onClick: (event) => {
          if (isDragging) return;
          if (onSelectClick) onSelectClick(event);
          else onOpen?.();
        },
        onDoubleClick: (event) => {
          event.preventDefault();
          onOpen?.();
        },
      })}
      onContextMenu={onContextMenu}
    >
      {!disabled && (
        <button
          type="button"
          className="mm-item-drag-handle"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${label || "item"}`}
          title="Drag to reorder"
          onClick={(event) => event.stopPropagation()}
        >
          <GripVertical size={14} aria-hidden="true" />
        </button>
      )}
      {children}
    </div>
  );
}

export function MenuManagerDndProvider({
  disabled = false,
  fluid = false,
  sectionIds,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDragCancel,
  activeDragLabel = null,
  activeDragCount = 1,
  children,
}) {
  const sensors = useMenuManagerDndSensors({ fluid });
  const sortableSectionIds = useMemo(
    () => sectionIds.map((id) => sectionDndId(id)),
    [sectionIds],
  );

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      autoScroll={{ threshold: { x: 0.12, y: 0.16 }, acceleration: 12 }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <SortableContext items={sortableSectionIds} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
        {activeDragLabel ? (
          <div className="mm-drag-overlay-card">
            <span>{activeDragLabel}</span>
            {activeDragCount > 1 ? (
              <span className="mm-drag-overlay-badge" data-testid="drag-group-badge">
                {activeDragCount}
              </span>
            ) : null}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

export function SortableItemGrid({
  sectionId,
  itemIds,
  dndEnabled = true,
  children,
}) {
  if (!dndEnabled) {
    return (
      <div className="mm-item-grid" data-section-drop={sectionId}>
        {children}
      </div>
    );
  }

  return (
    <SortableItemGridActive sectionId={sectionId} itemIds={itemIds}>
      {children}
    </SortableItemGridActive>
  );
}

function SortableItemGridActive({ sectionId, itemIds, children }) {
  const sortableIds = useMemo(() => itemIds.map((id) => itemDndId(id)), [itemIds]);
  const { setNodeRef, isOver } = useDroppable({
    id: containerDndId(sectionId),
    data: { type: "container", sectionId },
  });

  return (
    <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
      <div
        ref={setNodeRef}
        className={`mm-item-grid ${isOver ? "mm-item-grid--drop-target" : ""}`}
        data-section-drop={sectionId}
      >
        {children}
      </div>
    </SortableContext>
  );
}

export function isolateInteractivePointer(event) {
  event.stopPropagation();
}

export { itemDndId, sectionDndId, parseItemDndId, parseSectionDndId, containerDndId };

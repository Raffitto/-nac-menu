import fs from "fs";
import path from "path";
import React from "react";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ItemFrame } from "./MenuManagerDnd";
import useCoarsePointer from "./hooks/useCoarsePointer";

const manager = fs.readFileSync(path.join(__dirname, "MenuManager.jsx"), "utf8");
const dnd = fs.readFileSync(path.join(__dirname, "MenuManagerDnd.jsx"), "utf8");

function fireTouch(node, type, x, y) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  node.dispatchEvent(event);
}

describe("Menu Manager touch selection", () => {
  test("sortable cards no longer send ordinary clicks to selection", () => {
    expect(dnd).not.toMatch(/onClick=\{\(event\) => \{\s*if \(isDragging\) return;\s*if \(onSelectClick\) onSelectClick\(event\);/);
    expect(dnd).toContain("mm-item-drag-handle");
    expect(dnd).toContain("onLongPressSelect");
    expect(dnd).toContain("touchSelect");
  });

  test("filtered lists use the same tap-open and long-press-select path", () => {
    expect(dnd).toMatch(/if \(!dndEnabled\)[\s\S]*touchSelect/);
    expect(manager).toContain("touchSelect={compactInteraction}");
    expect(manager).toContain("onLongPressSelect");
    expect(manager).toContain("useCoarsePointer(true)");
  });

  test("Select, count, and Done stay visible for touch selection", () => {
    expect(manager).toContain('data-testid="menu-touch-select"');
    expect(manager).toContain('data-testid="menu-touch-select-count"');
    expect(manager).toContain('data-testid="menu-touch-select-done"');
    expect(manager).toContain("selectionApi.clear");
  });

  test("desktop click selection and keyboard sensors stay in place", () => {
    expect(manager).toContain("handleItemPointerSelect");
    expect(dnd).toContain("KeyboardSensor");
    expect(dnd).toContain("onSelectClick");
    expect(dnd).toContain("onDoubleClick");
  });

  test("touch tap opens, swipe does not select, and long-press selects", () => {
    jest.useFakeTimers();
    const onOpen = jest.fn();
    const onLongPressSelect = jest.fn();
    const onSelectClick = jest.fn();
    render(
      <ItemFrame
        itemId="dish-1"
        sectionId="sec-1"
        dndEnabled={false}
        touchSelect
        onOpen={onOpen}
        onSelectClick={onSelectClick}
        onLongPressSelect={onLongPressSelect}
      >
        Olives
      </ItemFrame>,
    );
    const card = screen.getByTestId("sortable-item-dish-1");

    fireTouch(card, "pointerdown", 20, 20);
    fireTouch(card, "pointerup", 20, 20);
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onSelectClick).not.toHaveBeenCalled();
    expect(onLongPressSelect).not.toHaveBeenCalled();

    onOpen.mockClear();
    fireTouch(card, "pointerdown", 20, 20);
    fireTouch(card, "pointermove", 20, 48);
    fireTouch(card, "pointerup", 20, 48);
    fireEvent.click(card);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onLongPressSelect).not.toHaveBeenCalled();

    fireTouch(card, "pointerdown", 20, 20);
    jest.advanceTimersByTime(500);
    fireTouch(card, "pointerup", 20, 20);
    fireEvent.click(card);
    expect(onLongPressSelect).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  test("after one item is selected, a later swipe does not add another selection", () => {
    jest.useFakeTimers();
    const onLongPressSelect = jest.fn();
    const onSelectClick = jest.fn();
    render(
      <ItemFrame
        itemId="dish-2"
        sectionId="sec-1"
        dndEnabled={false}
        touchSelect
        selectionMode
        selected
        onOpen={() => {}}
        onSelectClick={onSelectClick}
        onLongPressSelect={onLongPressSelect}
      >
        Hummus
      </ItemFrame>,
    );
    const card = screen.getByTestId("sortable-item-dish-2");
    fireTouch(card, "pointerdown", 16, 16);
    fireTouch(card, "pointermove", 16, 60);
    fireTouch(card, "pointerup", 16, 60);
    fireEvent.click(card);
    expect(onLongPressSelect).not.toHaveBeenCalled();
    expect(onSelectClick).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});


describe("compact and read-only regression", () => {
  test("compact width or coarse pointer selects the tap-open interaction, and resets on resize", () => {
    const previous = window.matchMedia;
    let listener;
    const mq = { matches: true, addEventListener: jest.fn((_, fn) => { listener = fn; }), removeEventListener: jest.fn() };
    window.matchMedia = jest.fn(() => mq);
    try {
      const { result, unmount } = renderHook(() => useCoarsePointer(true));
      expect(window.matchMedia).toHaveBeenCalledWith("(pointer: coarse), (max-width: 768px)");
      expect(result.current).toBe(true);
      act(() => { mq.matches = false; listener(); });
      expect(result.current).toBe(false);
      unmount();
      expect(mq.removeEventListener).toHaveBeenCalledWith("change", listener);
    } finally { window.matchMedia = previous; }
  });

  test("a mouse click at a compact breakpoint opens instead of selecting", () => {
    const onOpen = jest.fn();
    const onSelectClick = jest.fn();
    render(<ItemFrame itemId="compact-mouse" sectionId="sec-1" dndEnabled={false} touchSelect onOpen={onOpen} onSelectClick={onSelectClick}>Dish</ItemFrame>);
    const card = screen.getByTestId("sortable-item-compact-mouse");
    fireEvent.pointerDown(card, { clientX: 20, clientY: 20, pointerType: "mouse", button: 0 });
    fireEvent.pointerUp(card, { clientX: 20, clientY: 20, pointerType: "mouse", button: 0 });
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onSelectClick).not.toHaveBeenCalled();
  });

  test("read-only categories and sections do not offer mutation controls or execute handlers", () => {
    expect(manager).toMatch(/!readOnlyMenu && \(<button className="mm-sidebar-add-btn"/);
    expect(manager).toMatch(/!readOnlyMenu && \(<div className="mm-cat-actions"/);
    expect(manager).toMatch(/!readOnlyMenu && \(<div\s+className="mm-section-actions"/);
    expect(manager).toMatch(/!readOnlyMenu && \(<MenuManagerTooltip label=\{MENU_TOOLTIPS.addItem\}/);
    expect(manager).toContain("onOpen={readOnlyMenu ? undefined : () => openEditItem(item)}");
    for (const handler of ["handleSaveSection", "handleDeleteSection", "handleReorderSection", "handleReorderCategory", "openEditItem"]) {
      expect(manager.split(`const ${handler} = useCallback(`)[1].split("\n")[1]).toContain("if (readOnlyMenu) return;");
    }
  });
});

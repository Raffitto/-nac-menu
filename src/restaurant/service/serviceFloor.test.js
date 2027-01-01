import ServiceFloor from "./ServiceFloor";
import FloorCanvas from "./FloorCanvas";
import { defaultLayoutDocument } from "./layoutDocument";
import { tableExtent, WORLD_HEIGHT, WORLD_WIDTH } from "./floorHitTargets";
import { fireEvent, render, screen } from "@testing-library/react";
import { KHOBAR_TABLES } from "../layouts/khobarFloor";
import { FLOOR_SECTIONS, floorSection } from "./floorSections";
import CashierWorkspace from "./CashierWorkspace";
import HostWorkspace from "./HostWorkspace";
import WaiterWorkspace from "./WaiterWorkspace";

const layoutDoc = {
  activeId: "weekday",
  layouts: [{
    id: "weekday",
    name: "Weekday",
    zones: [{ id: "indoor", name: "Indoor", points: [{ x: 2, y: 42 }, { x: 58, y: 42 }, { x: 58, y: 86 }, { x: 2, y: 86 }] }],
    tables: [
      { id: "khobar:12", label: "12", x: 10, y: 64, shape: "square", zone: "indoor", active: true },
      { id: "khobar:50", label: "50", x: 10, y: 8, shape: "round", zone: "outdoor", active: true },
    ],
    shifts: [{ id: "dinner", label: "Dinner", start: "17:00", end: "21:00" }],
  }],
};

const state = {
  developmentDatabase: true,
  branchId: "khobar",
  revision: 1,
  sessions: [],
  tables: [
    { id: "khobar:12", label: "12", status: "open", active: true, floorId: "indoor" },
    { id: "khobar:50", label: "50", status: "open", active: true, floorId: "outdoor" },
  ],
  guests: [],
  orders: [],
  bills: [],
  payments: [],
  visits: [],
  shifts: [],
  adjustments: [],
  reservations: [],
  waitlist: [],
};

function floorSignature() {
  const floor = screen.getByTestId("service-floor");
  const tables = [...floor.querySelectorAll(".kh-table")].map((node) => node.getAttribute("data-label")).sort();
  const sections = [...floor.querySelectorAll("[aria-label='Floors'] button")].map((node) => node.textContent);
  return { tables, sections };
}

test("every Khobar table is on one of the five sections", () => {
  const ids = new Set(FLOOR_SECTIONS.map((row) => row.id));
  const seen = new Set();
  KHOBAR_TABLES.forEach((table) => {
    const section = floorSection(table);
    expect(ids.has(section)).toBe(true);
    seen.add(section);
  });
  expect([...seen].sort()).toEqual([...ids].sort());
});

test("mobile reception table list selects existing active tables without dispatching operations", () => {
  const dispatch = jest.fn(() => ({ ok: true }));
  const report = jest.fn();
  const listState = { ...state, tables: [...state.tables,
    { id: "khobar:14", label: "14", status: "occupied", active: true },
    { id: "khobar:15", label: "15", status: "combined", active: true },
    { id: "khobar:hidden", label: "999", status: "open", active: false }] };
  render(
    <HostWorkspace
      restaurant={{ state: listState }}
      dispatch={dispatch}
      report={report}
      screen={{ waitlist: [], walkCards: {} }}
      setScreen={() => {}}
      currentTime={Date.parse("2026-12-16T16:00:00+03:00")}
      onRole={() => {}}
      layoutDoc={layoutDoc}
      role="host"
      intelligence={() => Promise.resolve({ ok: true, available: false })}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  expect(screen.getByRole("button", { name: "Table 14 Occupied" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Table 15 Occupied" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Table 999 Free" })).not.toBeInTheDocument();
  const choice = screen.getByRole("button", { name: "Table 12 Free" });
  expect(choice.className).toContain("desk-table-choice");
  fireEvent.click(choice);
  expect(screen.getByRole("tab", { name: "Floor plan" })).toHaveAttribute("aria-selected", "true");
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  fireEvent.click(screen.getByRole("button", { name: "Table 14 Occupied" }));
  expect(report).toHaveBeenCalledWith(expect.stringContaining("occupied"));
  expect(dispatch).not.toHaveBeenCalled();
});

test("reception, waiter, and cashier render the same floor", () => {
  const { unmount: unmountHost } = render(
    <HostWorkspace
      restaurant={{ state }}
      dispatch={() => ({ ok: true })}
      report={() => {}}
      screen={{ waitlist: [], walkCards: {} }}
      setScreen={() => {}}
      currentTime={Date.parse("2026-12-16T16:00:00+03:00")}
      onRole={() => {}}
      layoutDoc={layoutDoc}
      role="host"
      intelligence={() => Promise.resolve({ ok: true, available: false })}
    />,
  );
  const host = floorSignature();
  unmountHost();

  const { unmount: unmountWaiter } = render(
    <WaiterWorkspace
      restaurant={{ state, menu: { lines: [] } }}
      dispatch={() => ({ ok: true })}
      report={() => {}}
      screen={{}}
      setScreen={() => {}}
      menu={{ lines: [] }}
      onRole={() => {}}
      layoutDoc={layoutDoc}
    />,
  );
  const waiter = floorSignature();
  unmountWaiter();

  render(
    <CashierWorkspace
      restaurant={{ state }}
      dispatch={() => ({ ok: false })}
      screen={{ billRequests: {}, tenders: {}, notes: {} }}
      setScreen={() => {}}
      role="cashier"
      layoutDoc={layoutDoc}
    />,
  );
  const cashier = floorSignature();

  expect(cashier.tables).toEqual(["12", "50"]);
  expect(cashier.sections).toEqual(["All", "Indoor Right", "Outdoor Left", "Outdoor Right", "Outdoor Lagoon", "Bar Section"]);
  expect(cashier).toEqual(host);
  expect(cashier).toEqual(waiter);
});

test.each([[1440, 900], [1024, 768], [820, 1180], [390, 844]])(
  "the fitted canvas contains every target at %i × %i with room for desk controls",
  (width, height) => {
    const { container } = render(<ServiceFloor state={state} layout={defaultLayoutDocument().layouts[0]} />);
    const canvas = screen.getByLabelText("Floor canvas");
    const widthAvailable = width <= 800 ? width - 32 : Math.floor(width * 0.6);
    const heightAvailable = height - 360;
    Object.defineProperties(canvas, {
      clientWidth: { value: widthAvailable },
      clientHeight: { value: heightAvailable },
    });
    fireEvent.click(screen.getByText("Fit floor"));
    const world = container.querySelector(".kh-world");
    const scale = Number(world.dataset.scale);
    expect(scale).toBeGreaterThan(0);
    expect(scale * WORLD_WIDTH).toBeLessThanOrEqual(widthAvailable);
    expect(scale * WORLD_HEIGHT).toBeLessThanOrEqual(heightAvailable);
    const targets = [...world.querySelectorAll(".kh-table")];
    expect(targets.map((node) => node.dataset.label)).toEqual(KHOBAR_TABLES.map((row) => row.label));
    targets.forEach((node, i) => {
      const x = parseFloat(node.style.left) * WORLD_WIDTH / 100;
      const y = parseFloat(node.style.top) * WORLD_HEIGHT / 100;
      const { w, h } = tableExtent({ ...KHOBAR_TABLES[i], w: parseFloat(node.style.width) / 10, h: parseFloat(node.style.height) / 10 });
      expect(Math.min(x - w / 2, y - h / 2, WORLD_WIDTH - x - w / 2, WORLD_HEIGHT - y - h / 2)).toBeGreaterThanOrEqual(-0.01);
    });
  },
);

test("pinching from a table zooms without a guest transfer, furniture edit or accidental selection", () => {
  const onPullGuest = jest.fn();
  const onMove = jest.fn();
  const onSelect = jest.fn();
  render(<FloorCanvas state={state} tables={layoutDoc.layouts[0].tables} onSelect={onSelect} onMove={onMove} onPullGuest={onPullGuest} />);
  const canvas = screen.getByLabelText("Floor canvas");
  const table = canvas.querySelector(".kh-table");
  const pointer = (target, type, pointerId, clientX) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 100 });
    Object.defineProperty(event, "pointerId", { value: pointerId });
    fireEvent(target, event);
  };
  pointer(table, "pointerdown", 1, 100);
  pointer(canvas, "pointerdown", 2, 200);
  pointer(table, "pointermove", 1, 50);
  pointer(canvas, "pointermove", 2, 250);
  pointer(canvas, "pointerup", 2, 250);
  pointer(table, "pointerup", 1, 50);
  fireEvent.click(table, { detail: 1 });
  expect(canvas.querySelector(".kh-world")).toHaveAttribute("data-scale", "2");
  expect(onMove).not.toHaveBeenCalled();
  expect(onPullGuest).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  pointer(table, "pointerdown", 3, 100);
  pointer(table, "pointerup", 3, 100);
  fireEvent.click(table, { detail: 1 });
  expect(onSelect).toHaveBeenCalledTimes(1);
});

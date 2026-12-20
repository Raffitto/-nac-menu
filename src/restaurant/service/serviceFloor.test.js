import { render, screen } from "@testing-library/react";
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
  const tables = [...floor.querySelectorAll(".floor-card")].map((node) => node.getAttribute("data-label")).sort();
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

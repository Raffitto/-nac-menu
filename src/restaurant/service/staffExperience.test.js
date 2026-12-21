import { fireEvent, render, screen } from "@testing-library/react";
import fs from "fs";
import path from "path";
import ServiceShell from "./ServiceShell";
import ServiceFloor from "./ServiceFloor";
import { defaultLayoutDocument } from "./layoutDocument";

const css = fs.readFileSync(path.resolve("src/restaurant/service/service.css"), "utf8");
const shell = fs.readFileSync(path.resolve("src/restaurant/service/ServiceShell.jsx"), "utf8");
const floor = fs.readFileSync(path.resolve("src/restaurant/service/ServiceFloor.jsx"), "utf8");
const canvas = fs.readFileSync(path.resolve("src/restaurant/service/FloorCanvas.jsx"), "utf8");
const server = fs.readFileSync(path.resolve("scripts/local-restaurant/server.mjs"), "utf8");
const holdSql = fs.readFileSync(path.resolve("scripts/local-restaurant/tableHoldGuard.sql"), "utf8");

afterEach(() => localStorage.clear());

test("staff screens keep Switch user and add a visible Exit that locks the PIN pad", () => {
  expect(shell).toContain('className="nac-pin-switch" onClick={lockPinPad}>Switch user');
  expect(shell).toContain('className="nac-staff-exit" onClick={lockPinPad}>Exit');
  expect(shell).toContain("function lockPinPad()");
});

test("floor appearance defaults to light and uses its own storage key", () => {
  expect(shell).toContain('nac-floor-appearance');
  expect(shell).toContain('return localStorage.getItem(FLOOR_APPEARANCE_KEY) === "dark" ? "dark" : "light"');
  expect(shell).not.toContain('localStorage.getItem("nac-staff-appearance")');
  expect(shell).not.toContain("nac-staff-appearance\")");
  render(<ServiceShell />);
  expect(screen.getByTestId("restaurant-sim")).toHaveAttribute("data-appearance", "light");
  fireEvent.click(screen.getByRole("button", { name: "Dark" }));
  expect(screen.getByTestId("restaurant-sim")).toHaveAttribute("data-appearance", "dark");
  expect(localStorage.getItem("nac-floor-appearance")).toBe("dark");
});

test("occupied Reception and Waiter tables keep the legend green after the glass button rule", () => {
  const glass = css.lastIndexOf(".svc.svc-live .desk button:not(.svc-primary)");
  const occupied = css.lastIndexOf('.svc.svc-live .desk button.kh-table[data-status="occupied"]');
  expect(glass).toBeGreaterThan(-1);
  expect(occupied).toBeGreaterThan(glass);
  expect(css).toMatch(/button\.kh-table\[data-status="occupied"\][\s\S]{0,180}background:\s*#1f7a4d/);
});

test("service floor tables stay tap-to-select and do not receive a move handler", () => {
  expect(floor).toContain("<FloorCanvas");
  expect(floor).not.toContain("onMove=");
  expect(canvas).toContain("if (next && onMove) onMove(table.label");
});

test("a discarded full-state read is fetched again", () => {
  expect(shell).toMatch(/if \(serviceGeneration\.current !== generation \|\| pending\) \{\s*\/\/ A discarded full read[\s\S]*?resync\(\);/);
});

test("table holds refuse reserved and joined tables in the server path and the repo-only SQL guard", () => {
  expect(server).toContain('if (action === "setTableHold")');
  expect(server).toContain("restaurant_session_tables");
  expect(server).toContain("r.status in ('booked', 'arrived', 'seated')");
  expect(holdSql).toContain("restaurant_assert_table_hold_allowed");
  expect(holdSql).toContain("Not applied to staging or production");
});

test("occupied tables render with occupied status on the shared floor", () => {
  const layout = defaultLayoutDocument().layouts[0];
  render(
    <ServiceFloor
      state={{
        branchId: "khobar",
        tables: layout.tables.map((table) => ({
          id: table.id,
          label: table.label,
          status: table.label === "12" ? "occupied" : "open",
          active: true,
        })),
        sessions: [],
        reservations: [],
        guests: [],
      }}
      layout={layout}
      onSelect={() => {}}
    />,
  );
  expect(screen.getByRole("button", { name: /Table 12\. Occupied/i })).toHaveAttribute("data-status", "occupied");
});

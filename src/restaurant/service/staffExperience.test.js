import { fireEvent, render, screen, within } from "@testing-library/react";
import fs from "fs";
import path from "path";
import ServiceShell from "./ServiceShell";
import { canPerform } from "../contracts";
import ServiceFloor from "./ServiceFloor";
import { defaultLayoutDocument } from "./layoutDocument";

const css = fs.readFileSync(path.resolve("src/restaurant/service/service.css"), "utf8");
const shell = fs.readFileSync(path.resolve("src/restaurant/service/ServiceShell.jsx"), "utf8");
const floor = fs.readFileSync(path.resolve("src/restaurant/service/ServiceFloor.jsx"), "utf8");
const canvas = fs.readFileSync(path.resolve("src/restaurant/service/FloorCanvas.jsx"), "utf8");
const server = fs.readFileSync(path.resolve("scripts/local-restaurant/server.mjs"), "utf8");
const holdSql = fs.readFileSync(path.resolve("scripts/local-restaurant/tableHoldGuard.sql"), "utf8");

afterEach(() => localStorage.clear());

test("mobile reception table list keeps 44px targets", () => {
  expect(css).toMatch(/\.desk-table-choice \{[^}]*min-height:\s*44px/);
  expect(css).toMatch(/\.desk > \.desk-phone-switch \{[\s\S]*?overflow-x:\s*auto/);
});

test("phone staff chrome keeps 44px workspace and PIN controls", () => {
  expect(css).toMatch(/@media \(max-width: 700px\) \{[\s\S]*?\.svc\.svc-live \.nac-staff-workspaces select \{[^}]*min-height:\s*44px/);
  expect(css).toMatch(/\.nac-pin-switch \{[^}]*min-height:\s*44px/);
  expect(css).toMatch(/@media \(max-height: 900px\) \{[\s\S]*?\.nac-pin-keys button \{ width: 72px; height: 56px; \}/);
  expect(css).toMatch(/data-appearance="dark"\] main \.svc-card[\s\S]*?background:\s*rgba\(36, 50, 56/);
  expect(css).toMatch(/data-appearance="dark"\] \.live-day h2[\s\S]*?color:\s*#f3efe6/);
});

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
  expect(holdSql).not.toContain("create or replace function public.restaurant_set_table_hold");
  expect(holdSql).toContain("could not be confirmed");
  expect(holdSql).toContain("not safe to apply");
  expect(holdSql).toContain("live database function itself stays unguarded");
  expect(holdSql).toContain("Not applied to staging or production");
});

test("the demo notice and staff header do not shrink under the floor layout", () => {
  expect(css).toMatch(/\.svc\.svc-live \.svc-header,\s*\.svc\.svc-live \.svc-banner \{[\s\S]*?flex:\s*0 0 auto/);
  expect(css).toMatch(/\.svc\.svc-live \.svc-banner \{[\s\S]*?line-height:\s*1\.35/);
});

test("short 1024-wide desks keep one zone row and 44px floor controls", () => {
  expect(css).toMatch(/@media \(min-width: 981px\) and \(max-height: 820px\) \{[\s\S]*?\.floor-plan \.floor-tabs \{[\s\S]*?flex-wrap:\s*nowrap/);
  expect(css).toMatch(/@media \(min-width: 981px\) and \(max-height: 820px\) \{[\s\S]*?min-height:\s*44px/);
  expect(css).not.toMatch(/@media \(min-width: 981px\) and \(max-height: 820px\) \{[\s\S]*?min-height:\s*36px/);
});

test("a waiter can open a walk-in on a free table", () => {
  expect(canPerform("waiter", "openWalkIn")).toBe(true);
  expect(canPerform("waiter", "cancelReservation")).toBe(false);
});

test("dark guest tiles stay dark and seated details hide arrival actions", () => {
  expect(css).toMatch(/data-appearance="dark"\] \.desk-facts div[\s\S]*?background:\s*rgba\(36, 50, 56/);
  expect(css).toMatch(/data-appearance="dark"\] \.pos-ticket[\s\S]*?background:\s*#1b2428/);
  const desk = fs.readFileSync(path.resolve("src/restaurant/service/ReservationDesk.jsx"), "utf8");
  const host = fs.readFileSync(path.resolve("src/restaurant/service/HostWorkspace.jsx"), "utf8");
  expect(desk).not.toContain("Seated and completed parties stay on their saved time.");
  expect(desk).not.toContain("Duration is not recorded. A blank duration is not 90 minutes.");
  expect(desk).not.toContain("Reservation source is not recorded.");
  expect(host).not.toContain("Capacity is unverified. No seat count is assumed.");
  expect(host).toContain('selectedReservation.status === "booked"');
  expect(host).toContain('selectedReservation.status === "seated"');
  expect(host).not.toContain("Save reservation change");
  expect(css).toMatch(/\.desk-drawer-head \{[\s\S]*?display:\s*flex/);
  expect(css).toMatch(/@media \(max-width: 700px\) \{[\s\S]*?\.svc\.svc-live \.pos-body \{[\s\S]*?overflow-y:\s*auto/);
  expect(css).toMatch(/@media \(max-width: 700px\) \{[\s\S]*?\.svc\.svc-live \.pos-ticket,[\s\S]*?overflow:\s*visible/);
  expect(host).not.toContain("Some open tables have no verified seat count.");
  expect(css).toMatch(/data-appearance="dark"\] \.pos-tile-name[\s\S]*?color:\s*#f3efe6/);
  expect(css).toMatch(/data-appearance="dark"\] \.pos-total[\s\S]*?background:\s*rgba\(36, 50, 56/);
  expect(css).toMatch(/desk:has\(> \.desk-drawer\) \.desk-list[\s\S]*?display:\s*none/);
  expect(css).toMatch(/\.svc\.svc-live \.desk-quiet,[\s\S]*?color:\s*#4a3b22/);
  expect(css).toMatch(/data-appearance="dark"\] \.desk-quiet,[\s\S]*?color:\s*#e8d7b0/);
  expect(css).toMatch(/\.svc\.svc-live \.kh-guest \{[\s\S]*?scale\(min\(2, calc\(1 \/ var\(--kh-scale/);
  expect(css).toMatch(/\.kh-guest\[data-collide="1"\][\s\S]*?visibility:\s*hidden/);
  expect(canvas).toContain("compactLabel={view.scale < 0.85}");
  expect(canvas).toContain("firstGuestName");
  expect(canvas).toContain(".kh-zones text");
  expect(canvas).toContain("placeZoneTitles");
  expect(canvas).toContain("labelX");
  expect(css).toMatch(/\.kh-guest\[data-place="left"\]/);
  expect(css).toMatch(/\.kh-guest\[data-place="right"\]/);
});

test("phone guest details open as a full-width panel", () => {
  expect(css).toMatch(/@media \(max-width: 700px\) \{\s*\.svc\.svc-live \.desk:has\(> \.desk-drawer\) \{\s*display:\s*flex;/);
  expect(css).toMatch(/\.svc\.svc-live \.desk > \.desk-drawer \{[\s\S]*?width:\s*100%/);
});

test("phone zone chips scroll by swipe without a visible scrollbar", () => {
  expect(css).toMatch(/\.svc\.svc-live \.floor-tabs \{[\s\S]*?scrollbar-width:\s*none/);
  expect(css).toMatch(/\.svc\.svc-live \.floor-tabs::-webkit-scrollbar \{[\s\S]*?display:\s*none/);
  expect(css).toMatch(/@media \(min-width: 701px\) and \(max-width: 980px\) \{[\s\S]*?\.svc\.svc-live \.floor-plan \.floor-tabs \{[\s\S]*?flex-wrap:\s*nowrap/);
});

test("the opening floor fit keeps every table inside the canvas", () => {
  expect(canvas).not.toMatch(/0\.78/);
  expect(canvas).not.toMatch(/heightScale \* 1\.85/);
  expect(canvas).toMatch(/Math\.min\(widthScale, heightScale\) \* 0\.99/);
});

test("reception can add a guest from the plus control and the floor has no zoom buttons", () => {
  render(<ServiceShell />);
  expect(screen.getByRole("button", { name: "Add guest" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Zoom in" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Zoom out" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Fit floor" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  expect(screen.getByRole("dialog", { name: "Add guest" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  expect(screen.getByRole("dialog", { name: "Add reservation" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "4" }));
  expect(screen.getByRole("button", { name: "4" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "19:30" }));
  expect(screen.getByRole("button", { name: "19:30" })).toHaveAttribute("aria-pressed", "true");
});

test("tapping a free table offers a waiting guest or a walk-in", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: /Table 15\b/ }));
  const emptySheet = screen.getByRole("dialog", { name: "Table 15" });
  expect(emptySheet).toHaveTextContent("Add walk-in");
  fireEvent.click(within(emptySheet).getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Lina" } });
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
  fireEvent.click(screen.getByRole("button", { name: "Close details" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 15\b/ }));
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  expect(screen.getByRole("button", { name: /Table 15\b/ })).toHaveTextContent("Lina");
  expect(screen.getByRole("button", { name: /Table 15\b/ })).toHaveAttribute("data-status", "occupied");
});

test("dark staff screens use the gold NAC mark and tablet source text stays beside the name", () => {
  expect(shell).toContain('appearance === "dark" ? "/nac-logo-on-teal.svg" : "/nac-logo.svg"');
  expect(css).toMatch(/"time name party table status"/);
  expect(css).toMatch(/\.desk-list \.desk-row \.desk-source \{[\s\S]*?white-space:\s*nowrap/);
  expect(css).toMatch(/\.desk-source \{[^}]*text-overflow:\s*clip/);
  expect(css).not.toMatch(/\.desk-source \{[^}]*text-overflow:\s*ellipsis/);
});

test("the PIN pad test flag cannot turn the pad on outside Jest", () => {
  expect(shell).toContain('if (process.env.NODE_ENV === "test") return window.__NAC_PIN_PAD_TEST__ === true;');
  expect(shell).not.toContain("window.__NAC_PIN_PAD_TEST__ === true) return true");
});

test("Exit returns a PIN-pad session to the login pad", async () => {
  window.__NAC_PIN_PAD_TEST__ = true;
  sessionStorage.setItem("nac-dev-restaurant-token", "fixture");
  sessionStorage.setItem("nac-pin-activity", String(Date.now()));
  localStorage.setItem("nac-pin-device", "fixture-device");
  render(<ServiceShell databaseMode />);
  fireEvent.click(screen.getByRole("button", { name: "Exit" }));
  expect(await screen.findByRole("heading", { name: "Enter your login PIN" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();
  delete window.__NAC_PIN_PAD_TEST__;
  sessionStorage.clear();
});

test("an occupied table uses the occupied status colour", () => {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const layout = defaultLayoutDocument().layouts[0];
  render(
    <div className="svc svc-live">
      <div className="desk">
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
        />
      </div>
    </div>,
  );
  const occupied = screen.getByRole("button", { name: /Table 12\. Occupied/i });
  expect(occupied).toHaveAttribute("data-status", "occupied");
  expect(getComputedStyle(occupied).backgroundColor).toBe("rgb(31, 122, 77)");
  style.remove();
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

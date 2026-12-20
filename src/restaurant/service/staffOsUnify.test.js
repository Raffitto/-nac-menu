import { fireEvent, render, screen } from "@testing-library/react";
import fs from "fs";
import path from "path";
import CashierWorkspace from "./CashierWorkspace";
import KitchenWorkspace from "./KitchenWorkspace";

const css = fs.readFileSync(path.resolve("src/restaurant/service/service.css"), "utf8");
const shell = fs.readFileSync(path.resolve("src/restaurant/service/ServiceShell.jsx"), "utf8");
const server = fs.readFileSync(path.resolve("scripts/local-restaurant/server.mjs"), "utf8");
const waiterCss = fs.readFileSync(path.resolve("src/restaurant/waiter/waiterPos.css"), "utf8");

test("kitchen ticket lines stay in normal flow so names do not paint over each other", () => {
  expect(css).toContain(".svc-live .svc-ticket .svc-lines li > span");
  expect(css).toMatch(/\.svc-live \.svc-ticket \.svc-lines li > span[\s\S]{0,180}display:\s*block/);
  expect(css).toMatch(/\.svc-live \.svc-ticket \.svc-lines li > span[\s\S]{0,220}background:\s*transparent/);
  expect(css).not.toMatch(/\.svc-live \.svc-ticket span:not\(\.svc-status\)[^{]*\{[^}]*background:\s*#f9f9f7/);
});

test("cashier and waiter keep full dish names, prices, ticket total, and Pay visible", () => {
  expect(css).toMatch(/\.csh-dish[\s\S]{0,160}white-space:\s*normal/);
  expect(css).toMatch(/\.csh-ticket-foot[\s\S]{0,120}position:\s*sticky/);
  expect(waiterCss).toMatch(/\.pos-tile b[\s\S]{0,160}white-space:\s*normal/);
});

test("staff workspaces share the NAC light surface instead of a separate dark kitchen", () => {
  expect(css).toContain("--nac-staff-bg: #f9f9f7");
  expect(css).toContain("--nac-staff-ink: #30484e");
  expect(css).toMatch(/\.svc-live \.svc-ticket \{[\s\S]{0,220}background:\s*#fff/);
});

test("one staff sign-in leads to role-aware workspace navigation", () => {
  expect(shell).toContain("NAC staff sign-in");
  expect(shell).toContain("workspacesForSession");
  expect(shell).toContain('aria-label="Restaurant workspace"');
  expect(shell).toContain("applyLocalDiscount");
});

test("addItem and discountBill return a bill patch so the cashier does not wait for polling", () => {
  expect(server).toContain("await billSlice(");
  expect(server).toContain("action === \"discountBill\"");
});

test("cashier addItem stays revision-safe and every write returns the post-write revision", () => {
  expect(server).toMatch(/body\.action === "addItem"/);
  expect(server).toContain("return { ...acted, revision };");
  expect(server).not.toContain("return current == null ? acted : { ...acted, revision: current };");
});

test("kitchen controls stay compact so New Accepted Preparing and Ready remain above the fold", () => {
  expect(css).toMatch(/\.svc-live \.svc-kitchen \.svc-actions[\s\S]{0,180}display:\s*flex/);
  expect(css).toMatch(/\.svc-live \.svc-kitchen \.svc-stations[\s\S]{0,180}display:\s*flex/);
  expect(css).toMatch(/\.svc-live \.svc-kitchen > \.svc-card[\s\S]{0,220}padding:\s*8px/);
});

test("cashier floor Menu panel stacks above table cards", () => {
  expect(css).toMatch(/\.svc-header\.nac-staff-header[\s\S]{0,120}z-index:\s*50/);
  expect(css).toMatch(/\.nac-staff-menu-body[\s\S]{0,80}z-index:\s*60/);
});

test("kitchen renders each line field as its own block", () => {
  render(
    <KitchenWorkspace
      restaurant={{
        state: {
          sessions: [{ id: "session-1", tableId: "t12", guestId: "guest-1", status: "open" }],
          tables: [{ id: "t12", label: "12" }],
          guests: [{ id: "guest-1", name: "Layla" }],
          tickets: [{ id: "ticket-1", orderId: "order-1", sessionId: "session-1", station: "kitchen", status: "queued" }],
          orders: [{
            id: "order-1",
            sessionId: "session-1",
            items: [{
              id: "line-1",
              name: "Grilled Halloumi With Pomegranate, Herbs, And Warm Flatbread",
              quantity: 1,
              station: "kitchen",
              status: "queued",
              pricedAt: "2026-12-20T12:00:00.000Z",
            }],
          }],
          stations: [{ id: "st-1", code: "kitchen", name: "Kitchen", active: true }],
        },
      }}
      dispatch={() => ({ ok: true })}
      currentTime={Date.parse("2026-12-20T12:01:00.000Z")}
    />,
  );
  expect(screen.getByText(/Grilled Halloumi With Pomegranate, Herbs, And Warm Flatbread/)).toBeInTheDocument();
});

test("cashier add does not reopen the bill when the write returns a patch without a full snapshot", async () => {
  const dispatch = jest.fn((action) => {
    if (action === "addItem") return Promise.resolve({ ok: true, patch: { orders: [] } });
    return Promise.resolve({ ok: true });
  });
  render(
    <CashierWorkspace
      restaurant={{
        state: {
          developmentDatabase: true,
          sessions: [{ id: "session-1", status: "open", tableId: "khobar:12", guestId: "guest-1" }],
          tables: [{ id: "khobar:12", label: "12" }],
          guests: [{ id: "guest-1", name: "Eggs Check" }],
          orders: [{ id: "order-1", sessionId: "session-1", items: [{ id: "line-1", name: "Olives", price: 16, status: "queued", modifiers: [] }] }],
          bills: [{ id: "bill-1", sessionId: "session-1", status: "open", total: 16, totalMinor: 1600, outstanding: 16, amountProvenance: "snapshot", paid: false }],
          payments: [],
          visits: [],
          shifts: [],
          adjustments: [],
        },
      }}
      dispatch={dispatch}
      screen={{ billRequests: {}, tenders: {}, notes: {} }}
      setScreen={() => {}}
      role="cashier"
      menu={{ lines: [{ itemId: "hummus", name: "Hummus Beiruti With Warm Bread And Olive Oil", categoryName: "Starters", price: 28 }], rejected: 0, unavailable: 0 }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
  expect(screen.getByText("Hummus Beiruti With Warm Bread And Olive Oil")).toBeInTheDocument();
  expect(screen.getByText(/TOTAL 16 SAR/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "PAY" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Hummus Beiruti With Warm Bread And Olive Oil" }));
  await screen.findByRole("button", { name: "PAY" });
  expect(dispatch.mock.calls.map((call) => call[0])).toEqual(["addItem"]);
});

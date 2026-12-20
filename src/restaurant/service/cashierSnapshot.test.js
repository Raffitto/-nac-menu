import { applyLocalDiscount } from "./staffDiscount";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CashierWorkspace from "./CashierWorkspace";
import { defaultLayoutDocument } from "./layoutDocument";
import { hostTables } from "./floorLayout";
const { RECONSTRUCTED_LIMIT } = require("../priceSnapshot");

function openBill() {
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
}

function renderCashier(bill, items, mount = render) {
  if (mount === render) sessionStorage.clear();
  return mount(
    <CashierWorkspace
      restaurant={{
        state: {
          developmentDatabase: true,
          sessions: [{ id: "session-1", status: "open", tableId: "khobar:12", guestId: "guest-1" }],
          tables: [{ id: "khobar:12", label: "12" }],
          guests: [{ id: "guest-1", name: "Eggs Check" }],
          orders: [{ id: "order-1", sessionId: "session-1", items }],
          bills: [bill],
          payments: [],
          visits: [],
          shifts: [],
          adjustments: [],
        },
      }}
      dispatch={() => ({ ok: false })}
      screen={{ billRequests: {}, tenders: {}, notes: {} }}
      setScreen={() => {}}
      role="cashier"
    />,
  );
}

test("cashier uses the same reception floor layout", () => {
  const layoutDoc = defaultLayoutDocument();
  const layout = layoutDoc.layouts[0];
  const table = layout.tables.find((row) => row.label === "12");
  const state = {
    developmentDatabase: true,
    sessions: [{ id: "session-1", status: "open", tableId: table.id, guestId: "guest-1" }],
    tables: [{ id: table.id, label: "12", active: true, status: "occupied" }],
    guests: [{ id: "guest-1", name: "Layla" }],
    orders: [],
    bills: [],
    payments: [],
    visits: [],
    shifts: [],
    adjustments: [],
    reservations: [],
  };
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
  expect(screen.getByTestId("service-floor")).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Indoor Right" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Bar Section" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Table 12/ })).toBeInTheDocument();
  expect(hostTables(layout, state).map((row) => row.label)).toEqual(layout.tables.map((row) => row.label));
});

test("a paid table in cleaning is not labeled open", () => {
  const layoutDoc = defaultLayoutDocument();
  const layout = layoutDoc.layouts[0];
  const table = layout.tables.find((row) => row.label === "57");
  const state = {
    developmentDatabase: true,
    sessions: [],
    tables: [{ id: table.id, label: "57", active: true, status: "cleaning", hold: "cleaning" }],
    guests: [],
    orders: [],
    bills: [],
    payments: [],
    visits: [],
    shifts: [],
    adjustments: [],
    reservations: [],
  };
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
  fireEvent.click(screen.getByRole("tab", { name: "Outdoor Lagoon" }));
  const seat = screen.getByRole("button", { name: /Table 57/ });
  expect(seat).toHaveAccessibleName(/Cleaning/);
  expect(seat).not.toHaveAccessibleName(/Open/);
  expect(seat).toHaveAttribute("data-status", "cleaning");
});

test("a snapshotted bill shows the persisted amount", () => {
  renderCashier(
    { id: "bill-1", sessionId: "session-1", status: "open", total: 100, totalMinor: 10000, outstanding: 100, amountProvenance: "snapshot", paid: false },
    [{ id: "line-1", name: "2 Eggs Any Style", price: 100, priceMinor: 10000, status: "queued", modifiers: [] }],
  );
  openBill();
  expect(screen.getByText(/TOTAL 100 SAR/)).toBeInTheDocument();
  expect(within(screen.getByRole("complementary", { name: "Bill ticket" })).getByText(/New/)).toBeInTheDocument();
  expect(screen.getByText("incl. VAT 15%: 13.04 SAR")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "PAY" })).toBeInTheDocument();
  expect(screen.queryByText(/Persisted total/)).not.toBeInTheDocument();
  expect(screen.queryByText(RECONSTRUCTED_LIMIT)).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "PAY" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Mada" }));
  expect(screen.getByRole("dialog", { name: "Tip Suggestions" })).toBeInTheDocument();
  expect(screen.getByText("100.00 SAR")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "No Tip" }));
  expect(screen.getByText("100.00 SAR")).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Tip Suggestions" })).not.toBeInTheDocument();
});

test("the catalogue object does not blank the cashier", () => {
  render(
    <CashierWorkspace
      restaurant={{
        state: {
          developmentDatabase: true,
          sessions: [{ id: "session-1", status: "open", tableId: "khobar:12", guestId: "guest-1" }],
          tables: [{ id: "khobar:12", label: "12" }],
          guests: [{ id: "guest-1", name: "Eggs Check" }],
          orders: [{ id: "order-1", sessionId: "session-1", items: [{ id: "line-1", name: "Olives", price: 101, status: "served", modifiers: [] }] }],
          bills: [{ id: "bill-1", sessionId: "session-1", status: "open", total: 101, totalMinor: 10100, outstanding: 101, amountProvenance: "snapshot", paid: false }],
          payments: [],
          visits: [],
          shifts: [],
          adjustments: [],
        },
      }}
      dispatch={() => ({ ok: false })}
      screen={{ billRequests: {}, tenders: {}, notes: {} }}
      setScreen={() => {}}
      role="cashier"
      menu={{ lines: [{ itemId: "olives", name: "Olives", categoryName: "Starters", price: 12 }], rejected: 0, unavailable: 0 }}
    />,
  );
  openBill();
  expect(screen.getByRole("button", { name: "Olives" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Starters" })).toBeInTheDocument();
});

test("channel amounts stay on screen until Pay", async () => {
  sessionStorage.clear();
  const dispatch = jest.fn(() => ({ ok: false }));
  render(
    <CashierWorkspace
      restaurant={{
        state: {
          developmentDatabase: true,
          sessions: [{ id: "session-1", status: "open", tableId: "khobar:12", guestId: "guest-1" }],
          tables: [{ id: "khobar:12", label: "12" }],
          guests: [{ id: "guest-1", name: "Eggs Check" }],
          orders: [{ id: "order-1", sessionId: "session-1", items: [{ id: "line-1", name: "Olives", price: 101, status: "served", modifiers: [] }] }],
          bills: [{ id: "bill-1", sessionId: "session-1", status: "open", total: 101, totalMinor: 10100, outstanding: 101, amountProvenance: "snapshot", paid: false }],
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
    />,
  );
  openBill();
  fireEvent.click(screen.getByRole("button", { name: "Split" }));
  fireEvent.click(screen.getByRole("button", { name: "Mastercard" }));
  fireEvent.click(screen.getByRole("button", { name: "4" }));
  fireEvent.click(screen.getByRole("button", { name: "0" }));
  fireEvent.click(screen.getByRole("button", { name: "Add amount" }));
  fireEvent.click(screen.getByRole("button", { name: "Mada" }));
  fireEvent.click(screen.getByRole("button", { name: /61\.00 SAR/ }));
  expect(dispatch).not.toHaveBeenCalled();
  expect(screen.getByText("Remaining 0.00 SAR")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "PAY" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
  expect(dispatch.mock.calls[0][0]).toBe("settleSimulatedCheck");
  expect(dispatch.mock.calls[0][1].allocations.map((row) => [row.tender, row.amount])).toEqual([
    ["card", "40.00"],
    ["card", "61.00"],
  ]);
  const keys = dispatch.mock.calls[0][1].allocations.map((row) => row.idempotencyKey);
  expect(keys[0]).toContain("pay:");
  expect(keys[0]).not.toBe(keys[1]);
});

test("a sent product opens a bill when the check has no total", async () => {
  const dispatch = jest.fn(() => Promise.resolve({ ok: true, state: { bills: [] } }));
  render(
    <CashierWorkspace
      restaurant={{
        state: {
          developmentDatabase: true,
          sessions: [{ id: "session-1", status: "open", tableId: "khobar:12", guestId: "guest-1" }],
          tables: [{ id: "khobar:12", label: "12" }],
          guests: [{ id: "guest-1", name: "Eggs Check" }],
          orders: [{ id: "order-1", sessionId: "session-1", items: [] }],
          bills: [],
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
      menu={{ lines: [{ itemId: "eggs", name: "Scrambled Eggs", categoryName: "Breakfast", price: 49 }], rejected: 0, unavailable: 0 }}
    />,
  );
  openBill();
  fireEvent.click(screen.getByRole("button", { name: "Scrambled Eggs" }));
  await waitFor(() => expect(dispatch.mock.calls.map((call) => call[0])).toEqual(["addItem", "openBill"]));
});

test("a fresh 10 percent discount shows the outstanding total on the ticket and receipt", () => {
  renderCashier(
    { id: "bill-1", sessionId: "session-1", status: "open", total: 45, totalMinor: 4500, outstanding: 40.5, amountProvenance: "snapshot", paid: false },
    [
      { id: "line-1", name: "Olives", price: 16, status: "queued", modifiers: [] },
      { id: "line-2", name: "Beetroot Hummus & Feta", price: 29, status: "queued", modifiers: [] },
    ],
  );
  openBill();
  expect(screen.getByText(/TOTAL 40.50 SAR/)).toBeInTheDocument();
  expect(document.getElementById("csh-receipt").textContent).toMatch(/Total 40.50 SAR/);
  expect(document.getElementById("csh-receipt").textContent).not.toMatch(/Total 45 SAR/);
});

test("an unpriced check does not show a zero balance", () => {
  renderCashier(
    { id: "bill-1", sessionId: "session-1", status: "open", total: null, outstanding: null, amountProvenance: "unavailable", paid: false },
    [{ id: "line-1", name: "Olives", price: null, status: "served", modifiers: [] }],
  );
  openBill();
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  fireEvent.click(screen.getByRole("button", { name: "Mada" }));
  expect(screen.getByText("Remaining unavailable")).toBeInTheDocument();
  expect(screen.getByText("The amount is unavailable. Nothing was added.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "PAY" })).toBeDisabled();
});

test("a legacy bill identifies the reconstructed amount", () => {
  renderCashier(
    { id: "bill-1", sessionId: "session-1", status: "open", total: 100, totalMinor: 10000, outstanding: 100, amountProvenance: "reconstructed", amountLimitation: RECONSTRUCTED_LIMIT, paid: false },
    [{ id: "line-1", name: "2 Eggs Any Style", price: 100, status: "queued", modifiers: [] }],
  );
  openBill();
  expect(screen.getByText(RECONSTRUCTED_LIMIT)).toBeInTheDocument();
});

test("the open cashier ticket updates from 377 to 339.30 SAR on the confirmed percentage patch", () => {
  const bill = {
    id: "bill-1", sessionId: "session-1", status: "open", total: 377, totalMinor: 37700,
    outstanding: 377, amountProvenance: "snapshot", paid: false,
  };
  const items = [{ id: "line-1", name: "Test order", price: 377, status: "queued", modifiers: [] }];
  const { rerender } = renderCashier(bill, items);
  openBill();
  const total = screen.getByText("TOTAL 377 SAR");
  const [next] = applyLocalDiscount([bill], { billId: bill.id, basis: "percent", value: 10 });
  renderCashier(next, items, rerender);
  expect(total).toHaveTextContent("TOTAL 339.30 SAR");
  expect(screen.getByRole("button", { name: "PAY" })).toBeEnabled();
});

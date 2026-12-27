import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRestaurant, saveServiceSnapshot } from "../model";
import ServiceShell from "./ServiceShell";

function role(name) {
  const desk = screen.queryByRole("button", { name: "Desk" });
  if (desk && desk.getAttribute("aria-expanded") === "false") fireEvent.click(desk);
  fireEvent.click(screen.getByRole("button", { name }));
}

function chooseParty(party) {
  const group = screen.getByRole("group", { name: "Party size" });
  fireEvent.click(within(group).getByRole("button", { name: String(party) }));
}

function book(name, party = "2") {
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: name } });
  chooseParty(party);
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
}

function selectTable12() {
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
}

function seatLayla() {
  book("Layla");
  selectTable12();
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
}

function openLayla() {
  seatLayla();
  role("Waiter");
  const open = screen.queryByRole("button", { name: "Open dining session" });
  if (open && !open.disabled) fireEvent.click(open);
}

async function punchItem(name, { modifiers = [], note = "" } = {}) {
  fireEvent.click(screen.getByRole("button", { name: `Send ${name}` }));
  const dialog = screen.getByRole("dialog", { name: `Configure ${name}` });
  modifiers.forEach((label) => {
    fireEvent.click(within(dialog).getByRole("checkbox", { name: label }));
  });
  if (note) {
    fireEvent.change(within(dialog).getByLabelText(`Special instructions for ${name}`), { target: { value: note } });
  }
  fireEvent.click(within(dialog).getByRole("button", { name: /Add to Ticket/ }));
}

function sendKitchen() {
  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
}

test("an empty guest name is refused by the service", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/guest name required/i);
  expect(screen.getByText("No guests yet.")).toBeInTheDocument();
});

test("an unverified Khobar table does not invent a seat count", () => {
  render(<ServiceShell />);
  book("Layla", "3");
  selectTable12();
  expect(screen.getAllByText(/seat count is not verified/i).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Mark arrived" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Cancel reservation" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Mark no-show" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled();
});

test("the waiting list stays on the screen until it is booked", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: /Waiting list/ }));
  fireEvent.change(screen.getByLabelText("Waiting list name"), { target: { value: "Sami" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to waiting list" }));
  expect(screen.getByText(/screen only/i)).toBeInTheDocument();
  const guests = screen.getByRole("region", { name: "Guests on this branch" });
  expect(within(guests).queryByText(/Sami/)).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Screen-only waiting list" })).getAllByText(/Sami/).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Search guests"), { target: { value: "Sami" } });
  expect(screen.getByText("No guests yet.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Book from waiting list" }));
  fireEvent.click(screen.getByText("Guest directory"));
  expect(within(screen.getByRole("region", { name: "Guests on this branch" })).getAllByText(/Sami/).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Search guests"), { target: { value: "Nope" } });
  expect(screen.getByText("No matching guest on this branch.")).toBeInTheDocument();
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/reservation/i);
});

test("a walk-in is seated through the reservation contract", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Walk in" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Nora" } });
  fireEvent.click(screen.getByRole("button", { name: "Add walk-in" }));
  expect(screen.getByRole("button", { name: /Nora · 2 · Arrived/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Table 12/ })).not.toHaveTextContent("Nora");
  selectTable12();
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/seated/i);
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("Nora");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("Occupied");
});

test("switching branch opens that branch's empty simulation", () => {
  render(<ServiceShell />);
  book("Layla");
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: "riyadh" } });
  expect(screen.getByRole("heading", { name: "Riyadh" })).toBeInTheDocument();
  expect(screen.queryByText(/Layla/)).not.toBeInTheDocument();
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/nothing was written/i);
  expect(screen.getByText(/Khobar floor stays on Khobar/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Table 50/ })).not.toBeInTheDocument();
});

test("an incomplete catalogue line is hidden and an unknown item cannot be sent", () => {
  render(<ServiceShell catalogue={[
    { itemId: "toast", name: "French Toast", price: "59 SAR", modifiers: [] },
    { name: "Broken", price: 5 },
    { itemId: "water", name: "Water", price: 8, modifiers: [] },
  ]} />);
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Walk in" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Catalogue" } });
  fireEvent.click(screen.getByRole("button", { name: "Add walk-in" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  role("Waiter");
  const open = screen.queryByRole("button", { name: "Open dining session" });
  if (open && !open.disabled) fireEvent.click(open);
  const allProducts = screen.queryByRole("button", { name: "All Products" });
  if (allProducts) fireEvent.click(allProducts);
  expect(screen.getByRole("heading", { name: "French Toast" })).toBeInTheDocument();
  expect(screen.queryByText("Broken")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Olives" })).not.toBeInTheDocument();
  expect(screen.getByText("1 catalogue line is incomplete and hidden.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Water" })).toBeInTheDocument();
  expect(screen.getByText(/not in the simulated service menu/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Send Water" })).toBeDisabled();
});

test("a delayed ticket is marked from the screen clock", async () => {
  render(<ServiceShell now={Date.now() + (6 * 60 * 1000)} />);
  openLayla();
  await punchItem("Olives");
  sendKitchen();
  role("Kitchen");
  const card = screen.getByRole("article");
  expect(card).toHaveAttribute("data-delayed", "true");
  expect(within(card).getByText("Delayed")).toBeInTheDocument();
  expect(within(card).getByText(/Elapsed/)).toBeInTheDocument();
  expect(screen.getAllByTestId(/kitchen-ticket-/)).toHaveLength(1);
});

test("host, waiter, kitchen, and cashier share one simulated service", async () => {
  render(<ServiceShell />);
  openLayla();
  expect(screen.getByText("Dining session is open")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Dining session is open" })).not.toBeInTheDocument();
  expect(screen.getByTestId("service-summary")).toHaveTextContent("open sessions 1");

  await punchItem("French Toast", { modifiers: [/Extra honey/], note: "No nuts" });
  sendKitchen();
  expect(within(screen.getByRole("region", { name: "Open order" })).getByText("63 SAR")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Open order" })).getByText(/Course: Appetizers\. No nuts/)).toBeInTheDocument();

  role("Kitchen");
  expect(screen.getAllByTestId(/kitchen-ticket-/)).toHaveLength(1);
  const card = screen.getByRole("article");
  expect(within(card).getByText(/No nuts/)).toBeInTheDocument();
  const stations = within(screen.getByRole("group", { name: "Preparation stations" }));
  expect(stations.getByRole("button", { name: "Kitchen" })).toHaveAttribute("aria-pressed", "true");
  expect(stations.getByRole("button", { name: "Unassigned" })).toBeEnabled();
  fireEvent.click(within(card).getByRole("button", { name: "Accept" }));
  expect(screen.getByTestId("service-banner")).not.toHaveTextContent(/Nothing was saved/i);
  expect(screen.getByRole("article")).toHaveAttribute("data-status", "accepted");
  fireEvent.click(within(screen.getByRole("article")).getByRole("button", { name: /^Start preparing/ }));
  expect(screen.getByRole("article")).toHaveAttribute("data-status", "preparing");
  expect(within(screen.getByRole("article")).getAllByText("Preparing").length).toBeGreaterThan(1);
  fireEvent.click(within(screen.getByRole("article")).getByRole("button", { name: /^Mark ready/ }));
  expect(screen.getByRole("article")).toHaveAttribute("data-status", "ready");
  fireEvent.click(within(screen.getByRole("article")).getByRole("button", { name: /^Mark served/ }));
  expect(screen.getByTestId("service-banner")).not.toHaveTextContent(/Nothing was saved/i);
  expect(screen.getByRole("article")).toHaveAttribute("data-status", "served");

  role("Waiter");
  fireEvent.click(screen.getByRole("button", { name: /^Mark served/ }));
  fireEvent.click(screen.getByRole("button", { name: "Request bill" }));
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/no bill was created/i);

  role("Cashier");
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
  expect(screen.getByText("TOTAL 63 SAR")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Split" }));
  fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
  "1000".split("").forEach((key) => fireEvent.click(screen.getByRole("button", { name: key })));
  fireEvent.click(screen.getByRole("button", { name: "Add amount" }));
  expect(screen.getByText(/cannot take more than the remaining amount/i)).toBeInTheDocument();
  expect(screen.getByText(/Remaining 63.00 SAR/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  fireEvent.click(screen.getByRole("button", { name: "0" }));
  fireEvent.click(screen.getByRole("button", { name: "Add amount" }));
  expect(screen.getByText(/Remaining 33.00 SAR/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.click(screen.getByRole("button", { name: "33.00 SAR" }));
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  await waitFor(() => expect(screen.getByTestId("service-banner")).toHaveTextContent(/simulated/i));

  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("region", { name: "Paid checks" })).toHaveTextContent(/63 SAR/);
  expect(screen.queryByText("No paid checks on this branch yet.")).not.toBeInTheDocument();
  expect(screen.getByTestId("service-banner")).not.toHaveTextContent(/Nothing was saved/i);
  fireEvent.click(screen.getByRole("button", { name: /Table 12 · 63 SAR · Paid/ }));
  expect(screen.getByRole("button", { name: "Discount" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Pay" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByText("Visit for Layla · 63 SAR")).toBeInTheDocument();
  expect(screen.getByText(/Transfer · 30 SAR · contract method simulated/)).toBeInTheDocument();
  expect(screen.getByText(/Cash · 33 SAR · contract method simulated/)).toBeInTheDocument();
  expect(screen.getByTestId("service-summary")).toHaveTextContent("visits 1");
  expect(screen.getByTestId("service-summary")).toHaveTextContent("paid bills 1");
  expect(screen.getByTestId("service-summary")).toHaveTextContent("open sessions 0");
  expect(screen.getByTestId("service-identity")).toHaveTextContent(/one ticket/i);

  role("Host");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("No guest");
  expect(screen.getByText("None seated")).toBeInTheDocument();
});

test("a refresh restores the completed visit, payment, and seated count", () => {
  const restaurant = createRestaurant({ branchId: "khobar" });
  const booked = restaurant.reserve({ guestName: "Layla", partySize: 2 });
  restaurant.assignTable(booked.reservation.id, "khobar:12");
  const opened = restaurant.openSession("khobar:12");
  restaurant.addItem(opened.session.id, { itemId: "olives" });
  restaurant.setKitchenStatus(opened.order.id, "preparing");
  restaurant.setKitchenStatus(opened.order.id, "ready");
  restaurant.markServed(opened.order.id);
  const bill = restaurant.openBill(opened.session.id);
  restaurant.pay(opened.session.id, {
    amount: bill.bill.total,
    tender: "cash",
    recordedAt: "2026-11-08T06:12:00.000Z",
    clientPaymentId: "layla-refresh",
  });
  restaurant.closeTable(opened.session.id);
  const storage = {
    map: new Map(),
    getItem(key) { return this.map.has(key) ? this.map.get(key) : null; },
    setItem(key, value) { this.map.set(key, String(value)); },
  };
  saveServiceSnapshot(storage, restaurant);
  render(<ServiceShell storage={storage} />);
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/1 completed visit/i);
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/0 seated reservations/i);
  expect(screen.getByTestId("service-banner")).not.toHaveTextContent(/ready for the first reservation/i);
  expect(screen.getByText("None seated")).toBeInTheDocument();
  role("Cashier");
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByText(/Cash · 16 SAR · contract method simulated/)).toBeInTheDocument();
  expect(screen.queryByText(/no timestamp/i)).not.toBeInTheDocument();
  expect(screen.getByText(/Visit for Layla · 16 SAR/)).toBeInTheDocument();
});

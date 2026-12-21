import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ServiceShell from "./ServiceShell";

function role(name) {
  const desk = screen.queryByRole("button", { name: "Desk" });
  if (desk && desk.getAttribute("aria-expanded") === "false") fireEvent.click(desk);
  fireEvent.click(screen.getByRole("button", { name }));
}

async function payAndClose(table) {
  role("Cashier");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${table}`) }));
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.click(screen.getByRole("button", { name: "No Tip" }));
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  await waitFor(() => expect(screen.getByTestId("service-banner")).toHaveTextContent(/simulated/i));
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

function drag(from, to) {
  const target = screen.getByRole("button", { name: to });
  document.elementFromPoint = () => target;
  fireEvent.pointerDown(from, { clientX: 0, clientY: 0, button: 0 });
  fireEvent.pointerMove(from, { clientX: 40, clientY: 20 });
  fireEvent.pointerUp(from, { clientX: 48, clientY: 24 });
  fireEvent.pointerMove(window, { clientX: 40, clientY: 20 });
  fireEvent.pointerUp(window, { clientX: 48, clientY: 24 });
}

test("a host drags an arrived guest onto table 22 and later moves the same session", async () => {
  render(<ServiceShell />);
  const geometry = screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x");
  book("Hana");
  fireEvent.click(screen.getByRole("button", { name: "Mark arrived" }));
  expect(screen.getByRole("button", { name: /Hana · 2 · Arrived/ })).toBeInTheDocument();
  drag(screen.getByRole("button", { name: /Hana · 2 · Arrived/ }), /Table 22/);
  expect(screen.getByRole("button", { name: "Seat here" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Hana · 2 · Arrived/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Hana");
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Occupied");
  expect(screen.getByRole("button", { name: /Hana · 2 · Seated/ })).toBeInTheDocument();

  role("Waiter");
  const open = screen.queryByRole("button", { name: "Open dining session" });
  if (open && !open.disabled) fireEvent.click(open);
  fireEvent.click(screen.getByRole("button", { name: "Send Olives" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Configure Olives" })).getByRole("button", { name: /Add to Ticket/ }));
  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
  role("Host");
  const session = screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-session");
  expect(session).toBeTruthy();

  drag(screen.getByRole("button", { name: /Table 22/ }), /Table 23/);
  expect(screen.getByRole("dialog", { name: "Choose custom combination" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Move party instead" }));
  const moved = screen.getByRole("button", { name: /Table 23/ });
  expect(moved).toHaveTextContent("Hana");
  expect(moved).toHaveTextContent("Occupied");
  expect(moved.getAttribute("data-session")).toBe(session);
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x")).toBe(geometry);

  fireEvent.click(screen.getAllByRole("button", { name: "Combine tables" })[0]);
  fireEvent.click(screen.getByRole("button", { name: /Table 24/ }));
  fireEvent.click(within(screen.getByRole("region", { name: "Table selection" })).getByRole("button", { name: "Combine tables" }));
  expect(screen.getByRole("button", { name: /Table 24/ })).toHaveTextContent("Combined");
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x")).toBe(geometry);
  expect(screen.getByTestId("service-summary")).toHaveTextContent("open sessions 1");

  role("Kitchen");
  fireEvent.click(screen.getByRole("button", { name: /^Start preparing/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Mark ready/ }));
  role("Waiter");
  fireEvent.click(screen.getByRole("button", { name: /^Mark served/ }));
  await payAndClose("23");
  role("Host");
  expect(screen.getByRole("button", { name: /Table 23/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 24/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x")).toBe(geometry);
});

test("a walk-in waits in Arrived until a table is chosen", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Walk in" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Nora" } });
  fireEvent.click(screen.getByRole("button", { name: "Add walk-in" }));
  expect(screen.getByRole("button", { name: /Nora · 2 · Arrived/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Upcoming/ })).toHaveTextContent("0");
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("No guest");
});

test("custom combination shares one session and Left frees both tables when nothing is owed", () => {
  render(<ServiceShell />);
  book("Lina");
  fireEvent.click(screen.getByRole("button", { name: "Mark arrived" }));
  drag(screen.getByRole("button", { name: /Lina · 2 · Arrived/ }), /Table 22/);
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  const session = screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-session");
  drag(screen.getByRole("button", { name: /Table 22/ }), /Table 23/);
  fireEvent.click(screen.getByRole("button", { name: "Custom combination" }));
  expect(screen.getByRole("button", { name: /Table 23/ }).getAttribute("data-session")).toBe(session);
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-session")).toBe(session);
  fireEvent.click(screen.getAllByRole("button", { name: "Left" })[0]);
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 23/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Lina · 2 · Left/ })).toBeInTheDocument();
});

test("Left keeps the table when a kitchen ticket is still open", () => {
  render(<ServiceShell />);
  book("Hana");
  fireEvent.click(screen.getByRole("button", { name: "Mark arrived" }));
  drag(screen.getByRole("button", { name: /Hana · 2 · Arrived/ }), /Table 22/);
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  role("Waiter");
  const open = screen.queryByRole("button", { name: "Open dining session" });
  if (open && !open.disabled) fireEvent.click(open);
  fireEvent.click(screen.getByRole("button", { name: "Send Olives" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Configure Olives" })).getByRole("button", { name: /Add to Ticket/ }));
  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
  role("Host");
  fireEvent.click(screen.getByRole("button", { name: /Hana · 2 · Seated/ }));
  fireEvent.click(screen.getAllByRole("button", { name: "Left" })[0]);
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/kitchen tickets are still open/i);
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Occupied");
});

test("multi-table selection keeps every tap until one confirmation", () => {
  render(<ServiceShell />);
  book("Nour");
  fireEvent.click(screen.getByRole("button", { name: "Mark arrived" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Multi-table seat" })[0]);
  ["30", "31", "16", "32"].forEach((label) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) }));
  });
  const bar = screen.getByRole("region", { name: "Table selection" });
  expect(bar).toHaveTextContent("4 selected");
  ["30", "31", "16", "32"].forEach((label) => expect(bar).toHaveTextContent(new RegExp(`\\b${label}\\b`)));
  expect(screen.getByRole("button", { name: /Table 30/ })).toHaveClass("kh-combine-pick");
  fireEvent.click(screen.getByRole("button", { name: /Table 32/ }));
  fireEvent.click(screen.getByRole("button", { name: /Table 34/ }));
  expect(bar).toHaveTextContent("4 selected");
  expect(bar).toHaveTextContent(/\b34\b/);
  expect(bar).not.toHaveTextContent(/\b32\b/);
  fireEvent.click(within(bar).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("region", { name: "Table selection" })).not.toBeInTheDocument();
  ["30", "31", "16", "34"].forEach((label) => {
    expect(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) })).toHaveTextContent("Available");
  });

  fireEvent.click(screen.getAllByRole("button", { name: "Multi-table seat" })[0]);
  ["30", "31", "16", "34"].forEach((label) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) }));
  });
  fireEvent.click(within(screen.getByRole("region", { name: "Table selection" })).getByRole("button", { name: "Combine tables" }));
  const session = screen.getByRole("button", { name: /Table 30/ }).getAttribute("data-session");
  expect(session).toBeTruthy();
  ["31", "16", "34"].forEach((label) => {
    expect(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) }).getAttribute("data-session")).toBe(session);
  });
  expect(screen.getByRole("button", { name: /Table 30/ })).toHaveTextContent("Occupied");
  expect(screen.getByRole("button", { name: /Table 31/ })).toHaveTextContent("Combined");
  expect(screen.getByRole("button", { name: /Table 16/ })).toHaveTextContent("Combined");

  fireEvent.click(screen.getAllByRole("button", { name: "Combine tables" })[0]);
  ["35", "33", "40"].forEach((label) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) }));
  });
  fireEvent.click(within(screen.getByRole("region", { name: "Table selection" })).getByRole("button", { name: "Cancel" }));
  ["35", "33", "40"].forEach((label) => {
    expect(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) })).toHaveTextContent("Available");
  });
  expect(screen.getByRole("button", { name: /Table 30/ }).getAttribute("data-session")).toBe(session);

  fireEvent.click(screen.getAllByRole("button", { name: "Combine tables" })[0]);
  fireEvent.click(screen.getByRole("button", { name: /Table 30/ }));
  expect(screen.getByTestId("service-banner")).toHaveTextContent(/already in this dining session/i);
  ["35", "33", "40"].forEach((label) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) }));
  });
  fireEvent.click(within(screen.getByRole("region", { name: "Table selection" })).getByRole("button", { name: "Combine tables" }));
  ["35", "33", "40"].forEach((label) => {
    const table = screen.getByRole("button", { name: new RegExp(`Table ${label}\\b`) });
    expect(table.getAttribute("data-session")).toBe(session);
    expect(table).toHaveTextContent("Combined");
  });
});

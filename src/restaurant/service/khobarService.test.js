import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ServiceShell from "./ServiceShell";

function role(name) {
  const desk = screen.queryByRole("button", { name: "Desk" });
  if (desk && desk.getAttribute("aria-expanded") === "false") fireEvent.click(desk);
  fireEvent.click(screen.getByRole("button", { name }));
}

test("a no-show stays on the reservation and does not take a table", () => {
  render(<ServiceShell />);
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Sami" } });
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  fireEvent.click(screen.getByRole("button", { name: "Mark no-show" }));
  expect(screen.getByRole("button", { name: /Sami · 2 · No-show/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Available");
  expect(screen.queryByRole("button", { name: "Seat on selected table" })).not.toBeInTheDocument();
});

test("table 22 is configured by a manager and then served through the bill", async () => {
  render(<ServiceShell />);
  expect(screen.queryByRole("button", { name: "Edit Floor Plan" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Desk access"), { target: { value: "manager" } });
  role("Waiter");
  expect(screen.queryByRole("button", { name: "Edit Floor Plan" })).not.toBeInTheDocument();
  role("Host");
  fireEvent.click(screen.getByRole("button", { name: "Edit Floor Plan" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  expect(screen.getByLabelText("Table number")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Minimum seats"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Maximum seats"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Set capacity" }));
  expect(screen.getByTestId("service-banner")).toHaveTextContent("Table 22 seats 2 to 4.");
  fireEvent.click(screen.getByRole("button", { name: "Back to service" }));

  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Lina" } });
  fireEvent.click(within(screen.getByRole("group", { name: "Party size" })).getByRole("button", { name: "5" }));
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("2 to 4 seats");
  expect(screen.getByRole("button", { name: "Seat here" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));

  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Hana" } });
  fireEvent.click(within(screen.getByRole("group", { name: "Party size" })).getByRole("button", { name: "2" }));
  fireEvent.click(screen.getByRole("button", { name: "Create reservation" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark arrived" }));
  expect(screen.getByRole("button", { name: /Hana · 2 · Arrived/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  fireEvent.click(screen.getByRole("button", { name: "Seat here" }));
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Occupied");

  fireEvent.click(screen.getByRole("button", { name: "Edit Floor Plan" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  expect(screen.getByRole("button", { name: "Delete table" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Back to service" }));

  role("Waiter");
  const open = screen.queryByRole("button", { name: "Open dining session" });
  if (open && !open.disabled) fireEvent.click(open);
  fireEvent.click(screen.getByRole("button", { name: "Send Olives" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Configure Olives" })).getByRole("button", { name: /Add to Ticket/ }));
  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
  role("Kitchen");
  fireEvent.click(screen.getByRole("button", { name: /^Start preparing/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Mark ready/ }));
  role("Waiter");
  fireEvent.click(screen.getByRole("button", { name: /^Mark served/ }));
  role("Cashier");
  fireEvent.click(screen.getByRole("button", { name: /Table 22/ }));
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.click(screen.getByRole("button", { name: "No Tip" }));
  fireEvent.click(screen.getByRole("button", { name: "PAY" }));
  await waitFor(() => expect(screen.getByTestId("service-banner")).toHaveTextContent(/simulated/i));
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByText("Visit for Hana · 16 SAR")).toBeInTheDocument();

  role("Host");
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("Available");
  expect(screen.getByRole("button", { name: /Table 22/ })).toHaveTextContent("No guest");
  expect(screen.getByText("None seated")).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("region", { name: "Guests on this branch" })).getByRole("button", { name: "Hana" }));
  expect(screen.getByRole("region", { name: "Guest profile" })).toHaveTextContent("1 closed visits on this branch");
});

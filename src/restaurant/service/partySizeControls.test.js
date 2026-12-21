import { fireEvent, render, screen, within } from "@testing-library/react";
import ServiceShell from "./ServiceShell";

function openWalkIn() {
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Walk in" }));
  return screen.getByRole("dialog", { name: "Walk in" });
}

function openReservation() {
  fireEvent.click(screen.getByRole("button", { name: "Add guest" }));
  fireEvent.click(screen.getByRole("button", { name: "Add reservation" }));
  return screen.getByRole("dialog", { name: "Add reservation" });
}

function partyGroup(dialog) {
  return within(dialog).getByRole("group", { name: "Party size" });
}

test.each([
  ["1", "1"],
  ["2", "2"],
  ["8", "8"],
  ["12", "12"],
])("walk-in party pill %s selects party of %s", (label, expected) => {
  render(<ServiceShell />);
  const dialog = openWalkIn();
  const group = partyGroup(dialog);
  fireEvent.click(within(group).getByRole("button", { name: label }));
  expect(within(group).getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
  expect(within(dialog).queryByRole("textbox", { name: /^Party size$/ })).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Guest name"), { target: { value: `Party${expected}` } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Add walk-in" }));
  expect(screen.getByRole("button", { name: new RegExp(`Party${expected} · ${expected} · Arrived`) })).toBeInTheDocument();
});

test("walk-in 12+ opens a larger-group field and keeps one party-size state", () => {
  render(<ServiceShell />);
  const dialog = openWalkIn();
  const group = partyGroup(dialog);
  fireEvent.click(within(group).getByRole("button", { name: "12+" }));
  expect(within(group).getByRole("button", { name: "12+" })).toHaveAttribute("aria-pressed", "true");
  const large = within(dialog).getByLabelText("Guests 13 or more");
  fireEvent.change(large, { target: { value: "15" } });
  expect(large).toHaveValue("15");
  expect(within(dialog).queryByRole("textbox", { name: /^Party size$/ })).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Guest name"), { target: { value: "LargeGroup" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Add walk-in" }));
  expect(screen.getByRole("button", { name: /LargeGroup · 15 · Arrived/ })).toBeInTheDocument();
});

test("reservation party pills share the same selected state without a duplicate field", () => {
  render(<ServiceShell />);
  const dialog = openReservation();
  const group = partyGroup(dialog);
  fireEvent.click(within(group).getByRole("button", { name: "8" }));
  expect(within(group).getByRole("button", { name: "8" })).toHaveAttribute("aria-pressed", "true");
  expect(within(dialog).queryByRole("textbox", { name: /^Party size$/ })).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Guest name"), { target: { value: "BookedEight" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Create reservation" }));
  expect(screen.getByRole("button", { name: /BookedEight · 8 · Booked/ })).toBeInTheDocument();
});

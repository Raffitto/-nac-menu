import { fireEvent, render, screen } from "@testing-library/react";
import KitchenWorkspace from "./KitchenWorkspace";
import ManagerDashboard from "./ManagerDashboard";
import { devIntelligence } from "../devApi/client";

jest.mock("../devApi/client", () => ({
  devIntelligence: jest.fn(async () => ({ ok: true, amountMinor: 0, financialWrites: 0 })),
}));

function restaurant() {
  return {
    state: {
      tables: [{ id: "khobar:12", label: "12" }],
      sessions: [{ id: "session-1", tableId: "khobar:12", guestId: "guest-1", status: "open" }],
      guests: [{ id: "guest-1", name: "Lina" }],
      orders: [{
        id: "order-1",
        sessionId: "session-1",
        items: [
          { id: "line-1", name: "Olives", status: "accepted", station: "kitchen", quantity: 1, course: "Starter", courseSource: "recorded" },
          { id: "line-2", name: "Brownie", status: "accepted", station: "kitchen", quantity: 1, course: "Dessert", courseSource: null },
        ],
      }],
      tickets: [
        { id: "ticket-1", orderId: "order-1", sessionId: "session-1", status: "accepted", station: "kitchen", stationName: "Kitchen" },
      ],
      stations: [
        { id: "station-kitchen", code: "kitchen", name: "Kitchen", active: true },
        { id: "station-bar", code: "bar", name: "Bar", active: true },
        { id: "station-dessert", code: "dessert", name: "Dessert", active: true },
        { id: "station-grill", code: "grill", name: "Grill", active: false },
      ],
    },
  };
}

test("the expediter shows a recorded course and can accept, prepare, ready, and remake", async () => {
  window.prompt = () => "Cold plate";
  devIntelligence.mockResolvedValue({ ok: true, amountMinor: 0, financialWrites: 0 });
  render(
    <KitchenWorkspace restaurant={restaurant()} dispatch={() => ({ ok: true })} currentTime={Date.parse("2026-11-19T12:00:00Z")} onRole={() => {}} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Expediter" }));
  expect(screen.getByText(/Olives/)).toHaveTextContent("Starter");
  expect(screen.getByText(/Brownie/)).not.toHaveTextContent("Dessert");
  fireEvent.click(screen.getByRole("button", { name: /^Accept, Olives, line / }));
  expect(devIntelligence).toHaveBeenCalledWith(expect.objectContaining({ action: "expediteItem", step: "accept", itemId: "line-1" }));
  fireEvent.click(screen.getByRole("button", { name: /^Prepare, Olives, line / }));
  fireEvent.click(screen.getByRole("button", { name: /^Ready, Olives, line / }));
  fireEvent.click(screen.getByRole("button", { name: /^Recall, Olives, line / }));
  expect(devIntelligence).toHaveBeenCalledWith(expect.objectContaining({ action: "expediteItem", step: "recall", itemId: "line-1" }));
  expect(await screen.findByText(/Recalled to the queue/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Remake, Olives, line / }));
  expect(await screen.findByText(/No charge was added/)).toBeInTheDocument();
  expect(devIntelligence).not.toHaveBeenCalledWith(expect.objectContaining({ step: "collect" }));
});

test("a manager saves a route to a recorded active station", () => {
  const dispatch = jest.fn();
  render(
    <ManagerDashboard
      restaurant={{ state: { ...restaurant().state, tables: [], itemStations: [] } }}
      orderMenu={[{ itemId: "olives", name: "Olives" }]}
      dispatch={dispatch}
    />,
  );
  const stations = screen.getByRole("combobox", { name: "Recorded stations" });
  expect(stations).toHaveTextContent("Kitchen");
  expect(stations).toHaveTextContent("Bar");
  expect(stations).toHaveTextContent("Dessert");
  expect(stations).not.toHaveTextContent("Grill");
  fireEvent.change(screen.getByRole("combobox", { name: "Product" }), { target: { value: "olives" } });
  fireEvent.change(stations, { target: { value: "station-kitchen" } });
  fireEvent.click(screen.getByRole("button", { name: "Save route" }));
  expect(dispatch).toHaveBeenCalledWith(
    "assignItemStation",
    { itemId: "olives", stationId: "station-kitchen" },
    expect.any(String),
  );
});

test("KitchenWorkspace syncs stationCode when initialStation changes", () => {
  const { rerender } = render(
    <KitchenWorkspace
      restaurant={restaurant()}
      dispatch={() => ({ ok: true })}
      currentTime={Date.parse("2026-11-19T12:00:00Z")}
      onRole={() => {}}
      initialStation="kitchen"
    />,
  );
  expect(screen.getByRole("button", { name: "Kitchen" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Bar" })).toHaveAttribute("aria-pressed", "false");
  rerender(
    <KitchenWorkspace
      restaurant={restaurant()}
      dispatch={() => ({ ok: true })}
      currentTime={Date.parse("2026-11-19T12:00:00Z")}
      onRole={() => {}}
      initialStation="bar"
    />,
  );
  expect(screen.getByRole("button", { name: "Bar" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Kitchen" })).toHaveAttribute("aria-pressed", "false");
});

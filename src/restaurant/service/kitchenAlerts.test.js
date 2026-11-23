import { rememberTicketIds, unseenKitchenTickets } from "./kitchenAlerts";

test("a refreshed kitchen does not treat an already alerted ticket as new", () => {
  const tickets = [
    { id: "order-1", status: "queued" },
    { id: "order-2", status: "queued" },
    { id: "order-3", status: "ready" },
  ];
  expect(unseenKitchenTickets(tickets, ["order-1"]).map((ticket) => ticket.id)).toEqual(["order-2"]);
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
  };
  const remembered = rememberTicketIds(storage, "nac-kds-alerted", ["order-1"], ["order-2"]);
  expect(unseenKitchenTickets(tickets, remembered)).toEqual([]);
});

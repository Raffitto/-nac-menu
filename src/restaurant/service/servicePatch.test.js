import { applyServicePatch, dropPendingServiceRows, optimisticServicePatch } from "./servicePatch";

test("a sent slice appears on a screen that already has the table", () => {
  const state = {
    tables: [{ id: "t16", label: "16", status: "open" }],
    sessions: [],
    orders: [],
    tickets: [],
  };
  const next = applyServicePatch(state, {
    tables: [{ id: "t16", status: "occupied", sessionId: "session-1" }],
    sessions: [{ id: "session-1", tableId: "t16", status: "open" }],
    orders: [{ id: "order-1", sessionId: "session-1", items: [{ id: "line-1", name: "Kale", station: "kitchen", status: "queued" }] }],
    tickets: [{ id: "ticket-order-1-kitchen", orderId: "order-1", sessionId: "session-1", station: "kitchen", status: "queued" }],
  });
  expect(next.tables[0].status).toBe("occupied");
  expect(next.orders[0].items[0].name).toBe("Kale");
  expect(next.tickets[0].station).toBe("kitchen");
});

test("a ready slice updates the matching station line", () => {
  const state = {
    orders: [{ id: "order-1", items: [{ id: "line-1", station: "kitchen", status: "queued" }, { id: "line-2", station: "bar", status: "queued" }] }],
    tickets: [{ id: "ticket-1", orderId: "order-1", station: "kitchen", status: "queued" }],
  };
  const next = applyServicePatch(state, {
    orders: [{ id: "order-1", itemsStatus: "ready", station: "kitchen" }],
    tickets: [{ id: "ticket-1", status: "ready" }],
  });
  expect(next.orders[0].items.map((item) => item.status)).toEqual(["ready", "queued"]);
  expect(next.tickets[0].status).toBe("ready");
});

test("a walk-in paints the table before the server answers and a failure puts it back", () => {
  const state = { tables: [{ id: "t15", label: "15", status: "open" }], sessions: [], guests: [], reservations: [] };
  const preview = optimisticServicePatch("openWalkIn", { tableId: "t15", partySize: 2 }, state);
  const shown = applyServicePatch(state, preview);
  expect(shown.tables[0].status).toBe("occupied");
  expect(shown.guests[0].name).toBe("Walk-in");
  const restored = dropPendingServiceRows(state);
  expect(restored.tables[0].status).toBe("open");
});

test("a cashier add paints the named line before the server answers", () => {
  const state = {
    sessions: [{ id: "session-15", tableId: "t15", status: "open" }],
    orders: [{ id: "order-15", sessionId: "session-15", items: [] }],
    tickets: [],
  };
  const preview = optimisticServicePatch("addItem", ["session-15", {
    itemId: "olives",
    name: "Olives",
    quantity: 1,
    clientKey: "csh-olives-1",
    price: 16,
  }], state);
  const shown = applyServicePatch(state, preview);
  expect(shown.orders[0].items[0].name).toBe("Olives");
  expect(shown.orders[0].items[0].price).toBe(16);
  expect(shown.tickets[0].station).toBe("kitchen");
});

test("a bill slice updates the cashier total without waiting for a poll", () => {
  const state = {
    bills: [{ id: "bill-15", sessionId: "session-15", total: 16, outstanding: 16, status: "open" }],
  };
  const next = applyServicePatch(state, {
    bills: [{ id: "bill-15", sessionId: "session-15", total: 32, outstanding: 32 }],
  });
  expect(next.bills[0].outstanding).toBe(32);
  expect(next.bills[0].total).toBe(32);
});

test("a cashier add updates the open bill total before the server answers", () => {
  const state = {
    sessions: [{ id: "session-15", tableId: "t15", status: "open" }],
    orders: [{ id: "order-15", sessionId: "session-15", items: [] }],
    tickets: [],
    bills: [{ id: "bill-15", sessionId: "session-15", total: 16, outstanding: 16, status: "open" }],
  };
  const preview = optimisticServicePatch("addItem", ["session-15", {
    itemId: "olives",
    name: "Olives",
    quantity: 1,
    clientKey: "csh-olives-2",
    price: 16,
  }], state);
  const shown = applyServicePatch(state, preview);
  expect(shown.bills[0].outstanding).toBe(32);
  expect(shown.bills[0].total).toBe(32);
});

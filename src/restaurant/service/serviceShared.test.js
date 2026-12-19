import {
  buildOrderMenu,
  dedupeTickets,
  discountExplanation,
  formatElapsed,
  mappedReasonText,
  openSessionForTable,
  paymentCall,
  reasonText,
  reservationByTable,
  serviceSlots,
  stockQuantityLabel,
  tableGroupLabel,
  ticketDelay,
} from "./serviceShared";

test("stock quantities show at most two decimals", () => {
  expect(stockQuantityLabel("280.947368421052")).toBe("280.95");
  expect(stockQuantityLabel(220)).toBe("220");
  expect(stockQuantityLabel(0)).toBe("0");
});

test("every table in a combination resolves to the same open session", () => {
  const state = {
    tables: [
      { id: "t50", label: "50", sessionId: "session-1" },
      { id: "t51", label: "51", sessionId: "session-1" },
      { id: "t52", label: "52", sessionId: "session-1" },
    ],
    sessions: [{
      id: "session-1",
      tableId: "t50",
      reservationId: "res-1",
      status: "open",
      combinedTableIds: ["t51", "t52"],
    }],
    reservations: [{ id: "res-1", tableId: "t50", status: "seated", guestId: "g1", partySize: 6 }],
  };
  expect(openSessionForTable(state, "t52").id).toBe("session-1");
  expect(reservationByTable(state, "t52").guestId).toBe("g1");
  expect(tableGroupLabel(state, "t52")).toBe("Tables 50 + 51 + 52");
});

test("queued and ready tickets are marked late only after their limit", () => {
  const since = 1000;
  expect(ticketDelay("queued", since, since + (5 * 60 * 1000)).delayed).toBe(false);
  expect(ticketDelay("queued", since, since + (5 * 60 * 1000) + 1).delayed).toBe(true);
  expect(ticketDelay("preparing", since, since + (10 * 60 * 1000) + 1).delayed).toBe(true);
  expect(ticketDelay("served", since, since + 999999).delayed).toBe(false);
  expect(ticketDelay("queued", null, since).delayed).toBe(false);
});

test("duplicate ticket ids collapse to one card", () => {
  const result = dedupeTickets([
    { id: "ticket:order-1" },
    { id: "ticket:order-1" },
    { id: "ticket:order-2" },
    { id: "" },
  ]);
  expect(result.tickets.map((ticket) => ticket.id)).toEqual(["ticket:order-1", "ticket:order-2"]);
  expect(result.duplicates).toBe(2);
});

test("the catalogue adapter hides incomplete lines and blocks items the service cannot sell", () => {
  const menu = buildOrderMenu([
    { itemId: "toast", name: "French Toast", price: "59 SAR", modifiers: [{ id: "honey", name: "Extra honey", price: "4 SAR" }] },
    { name: "Broken", price: 1 },
    { itemId: "water", name: "Water", price: 8, modifiers: [] },
    { itemId: "off", name: "Hidden", price: 5, available: false, modifiers: [] },
  ], [{ id: "toast", name: "French Toast", price: 59, modifiers: [] }]);
  expect(menu.rejected).toBe(1);
  expect(menu.unavailable).toBe(1);
  expect(menu.lines.map((line) => [line.itemId, line.orderable])).toEqual([
    ["toast", true],
    ["water", false],
  ]);
  expect(menu.lines[0].modifiers[0]).toMatchObject({ id: "honey", price: 4 });
});

test("simulated payments and discount permission stay on the shared contract", () => {
  expect(paymentCall("30")).toEqual({ amount: 30, method: "simulated", tender: null });
  expect(paymentCall("30", "cash")).toEqual({ amount: 30, method: "simulated", tender: "cash" });
  expect(discountExplanation("cashier").permitted).toBe(false);
  expect(discountExplanation("cashier").message).toMatch(/not permitted/i);
  expect(discountExplanation("ceo").permitted).toBe(true);
  expect(discountExplanation("ceo").message).toMatch(/no discount action/i);
  expect(formatElapsed(125000)).toBe("2m 05s");
  expect(formatElapsed((2 * 60 * 60 * 1000) + (15 * 60 * 1000))).toBe("2h 15m");
  expect(serviceSlots()).toContain("19:30");
  expect(serviceSlots()).toContain("08:00");
  expect(reasonText("shift_not_open")).toMatch(/shift/i);
  expect(mappedReasonText("branch_forbidden", "Fixed sign-in error.")).toMatch(/not granted for this branch/i);
  expect(mappedReasonText("transition_not_allowed", "Fallback.")).toMatch(/status transition is not allowed/i);
  expect(mappedReasonText("bill_finalized", "Fallback.")).toMatch(/finalized/i);
  expect(mappedReasonText("error_password_authentication_failed_for_user_postgres", "The restaurant service did not respond. Counts are not shown."))
    .toBe("The restaurant service did not respond. Counts are not shown.");
});

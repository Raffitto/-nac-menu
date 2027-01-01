import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createRestaurant, saveServiceSnapshot } from "../model";
import { menuFromLines } from "./catalogueView";
import { openTableOrder, readScopedWaiterDrafts, writeScopedWaiterDrafts } from "./posActions";
import WaiterPos from "./WaiterPos";

const lines = [{
  itemId: "toast",
  name: "French Toast",
  nameAr: "توست",
  price: 59,
  modifiers: [{ id: "honey", name: "Extra honey", price: 4 }],
  available: true,
  categoryId: "breakfast",
  categoryName: "Breakfast",
  categorySlug: "breakfast",
  station: "pass",
  categorySort: 2,
  sectionId: "sweets",
  sectionName: "Sweets",
  sectionSort: 1,
  image: null,
}];

function memory() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("a waiter seats a table, sends a noted item, and reopens the same order after refresh", () => {
  const storage = memory();
  const clockStorage = memory();
  const view = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} now={Date.parse("2026-11-08T10:00:00")} />,
  );

  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  expect(screen.getByRole("button", { name: /Table 12,/ })).toHaveAccessibleName(/Seats unverified/);
  expect(screen.getByRole("button", { name: /Table 12,/ })).not.toHaveAccessibleName(/\d+ seats/);
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Rana" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));

  expect(screen.getByText("Dine in (Table 12)")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rana" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Sweets" }));
  fireEvent.click(screen.getByRole("button", { name: /French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: /Extra honey/ }));
  fireEvent.change(screen.getByLabelText("Item note"), { target: { value: "Cut in half" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  expect(screen.getByText("Cut in half")).toBeInTheDocument();

  const beforePrint = screen.getByTestId("waiter-pos").getAttribute("data-revision");
  fireEvent.click(screen.getByRole("button", { name: "Print" }));
  expect(screen.getByText("Unavailable")).toBeInTheDocument();
  expect(screen.getByText(/Nothing was printed/)).toBeInTheDocument();
  expect(screen.getByTestId("waiter-pos")).toHaveAttribute("data-revision", beforePrint);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Send to Kitchen" }));
  expect(screen.getByText("Sent to the kitchen.")).toBeInTheDocument();
  expect(screen.getByText(/Kitchen · Sent/)).toBeInTheDocument();
  expect(screen.getByTestId("pos-total")).toHaveTextContent("63.00 SAR");
  expect(screen.getByText("Not on this check")).toBeInTheDocument();
  expect(screen.queryByText(/15%/)).not.toBeInTheDocument();

  const root = screen.getByTestId("waiter-pos");
  const sessionId = root.getAttribute("data-session");
  const orderId = root.getAttribute("data-order");
  const ticketId = root.getAttribute("data-ticket");
  const revision = root.getAttribute("data-revision");
  fireEvent.click(screen.getByRole("button", { name: /1 × French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: "Void" }));
  expect(screen.getByText(/cannot be voided/)).toBeInTheDocument();
  expect(screen.getByTestId("waiter-pos")).toHaveAttribute("data-revision", revision);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Tables" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  expect(screen.getByRole("button", { name: "Open order" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  expect(screen.getByText("Cut in half")).toBeInTheDocument();
  expect(screen.getByTestId("waiter-pos")).toHaveAttribute("data-sessions", "1");

  view.unmount();
  render(<WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} now={Date.parse("2026-11-08T10:30:00")} />);
  const restored = screen.getByRole("button", { name: /Table 12,/ });
  expect(restored).toHaveAccessibleName(/Rana/);
  expect(restored).toHaveAccessibleName(/Dining/);
  expect(restored).toHaveAccessibleName(/Seats unverified/);
  fireEvent.click(restored);
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  const again = screen.getByTestId("waiter-pos");
  expect(again).toHaveAttribute("data-session", sessionId);
  expect(again).toHaveAttribute("data-order", orderId);
  expect(again).toHaveAttribute("data-ticket", ticketId);
  expect(again).toHaveAttribute("data-sessions", "1");
  expect(screen.getByText("Cut in half")).toBeInTheDocument();
  expect(screen.getByTestId("pos-total")).toHaveTextContent("63.00 SAR");
});

function seatAndStage(guest, tableName) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Table ${tableName},`) }));
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: guest } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  const sweets = screen.queryByRole("button", { name: "Sweets" });
  if (sweets) fireEvent.click(sweets);
  fireEvent.click(screen.getByRole("button", { name: /French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: /Extra honey/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
}

function seatAndStageIn(view, guest, tableName) {
  fireEvent.click(view.getByRole("button", { name: new RegExp(`Table ${tableName},`) }));
  fireEvent.click(view.getByRole("button", { name: "Start order" }));
  fireEvent.click(view.getByRole("button", { name: "2" }));
  fireEvent.change(view.getByLabelText("Guest name"), { target: { value: guest } });
  fireEvent.click(view.getByRole("button", { name: "Done" }));
  const sweets = view.queryByRole("button", { name: "Sweets" });
  if (sweets) fireEvent.click(sweets);
  fireEvent.click(view.getByRole("button", { name: /French Toast/ }));
  fireEvent.click(view.getByRole("button", { name: /Extra honey/ }));
  fireEvent.click(view.getByRole("button", { name: "Add to order" }));
}

test("a second mounted waiter tab cannot overwrite another tab's newer table draft", () => {
  const storage = memory();
  const clockStorage = memory();
  const tab1 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStageIn(within(tab1.container), "Omar", "14");
  const tab2 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:01:00")} />,
  );
  const tab2View = within(tab2.container);
  fireEvent.click(tab2View.getByRole("button", { name: /Table 14,/ }));
  fireEvent.click(tab2View.getByRole("button", { name: "Open order" }));
  fireEvent.click(tab2View.getByRole("button", { name: "Sweets" }));
  fireEvent.click(tab2.container.querySelector(".pos-product"));
  fireEvent.click(tab2.container.querySelector(".pos-chip"));
  fireEvent.click(tab2View.getByRole("button", { name: "Add to order" }));
  const session14 = tab2View.getByTestId("waiter-pos").getAttribute("data-session");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[session14]).toHaveLength(2);

  const tab1View = within(tab1.container);
  fireEvent.click(tab1View.getByRole("button", { name: "Tables" }));
  seatAndStageIn(tab1View, "Rana", "12");

  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[session14]).toHaveLength(2);

  fireEvent.click(tab2View.getAllByRole("button", { name: "Remove French Toast" })[0]);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[session14]).toHaveLength(1);
  fireEvent.click(tab1View.getByRole("button", { name: "Tables" }));
  fireEvent.click(tab1View.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(tab1View.getByRole("button", { name: "Open order" }));
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[session14]).toHaveLength(1);
});

test("unsent drafts stay on their own table and waiter after refresh", () => {
  const storage = memory();
  const clockStorage = memory();
  const view = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStage("Rana", "12");
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Tables" }));
  seatAndStage("Omar", "14");
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  view.unmount();

  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:05:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("1 not sent");
  expect(screen.getByRole("button", { name: /Table 14/ })).toHaveTextContent("1 not sent");
  fireEvent.click(screen.getByRole("button", { name: /Table 12/ }));
  expect(screen.getByText("Rana")).toBeInTheDocument();
  expect(screen.getByTestId("pos-total")).toHaveTextContent("63.00 SAR");
  fireEvent.click(screen.getByRole("button", { name: "Tables" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 14,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  expect(screen.getByText("Omar")).toBeInTheDocument();
  expect(screen.getAllByText(/French Toast/).length).toBeGreaterThan(0);
});

test("rerendering the same waiter terminal with a new staffId does not leak or wipe drafts", () => {
  const storage = memory();
  const clockStorage = memory();
  const view = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStage("Rana", "12");
  const firstSession = screen.getByTestId("waiter-pos").getAttribute("data-session");
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "floor.khobar@nac.test",
    drafts: { [firstSession]: [{ localId: "floor-draft", itemId: "toast", name: "French Toast", quantity: 2, price: 118, modifiers: [] }] },
    sessions: [{ id: firstSession, tableId: "khobar:12", branchId: "khobar", status: "open" }],
  });

  view.rerender(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="floor.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("1 not sent");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("118.00 SAR");
  expect(screen.getByRole("button", { name: /Table 12/ })).not.toHaveTextContent("63.00 SAR");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[firstSession]).toHaveLength(1);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "floor.khobar@nac.test" })[firstSession][0].quantity).toBe(2);
});

test("another waiter on the same device does not see the first waiter's unsent lines", () => {
  const storage = memory();
  const clockStorage = memory();
  const view = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStage("Rana", "12");
  view.unmount();

  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="floor.khobar@nac.test" now={Date.parse("2026-11-08T10:05:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("button", { name: /Table 12/ })).not.toHaveTextContent("not sent");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("0.00 SAR");
});

test("restoring a closed paid check does not reopen the table or change the served order", () => {
  const storage = memory();
  const clockStorage = memory();
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  restaurant.addItem(opened.session.id, { itemId: "toast", quantity: 1, modifierIds: ["honey"] });
  restaurant.setKitchenStatus(opened.order.id, "accepted");
  restaurant.setKitchenStatus(opened.order.id, "preparing");
  restaurant.setKitchenStatus(opened.order.id, "ready");
  restaurant.markServed(opened.order.id);
  restaurant.openBill(opened.session.id);
  restaurant.pay(opened.session.id, { amount: restaurant.state.bills[0].total });
  restaurant.closeTable(opened.session.id);
  saveServiceSnapshot(storage, restaurant);
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { [opened.session.id]: [{ localId: "draft-1", itemId: "toast", name: "French Toast", quantity: 1, price: 63 }] },
    sessions: [{ id: opened.session.id, tableId: "khobar:12", branchId: "khobar", status: "closed" }],
  });

  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T11:00:00")} />,
  );
  const table = screen.getByRole("button", { name: /Table 12,/ });
  expect(table).toHaveAccessibleName(/Free/);
  expect(screen.getByTestId("waiter-pos")).toHaveAttribute("data-sessions", "0");
  fireEvent.click(table);
  expect(screen.getByRole("button", { name: "Start order" })).toBeInTheDocument();
  expect(screen.queryByText(/Not sent/)).not.toBeInTheDocument();
  expect(screen.queryByTestId("pos-total")).not.toBeInTheDocument();
});

test("unsent ticket lines survive a refresh instead of falling back to a zero check", () => {
  const storage = memory();
  const clockStorage = memory();
  const view = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} now={Date.parse("2026-11-08T10:00:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Rana" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Sweets" }));
  fireEvent.click(screen.getByRole("button", { name: /French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: /Extra honey/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  view.unmount();

  render(<WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} now={Date.parse("2026-11-08T10:05:00")} />);
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("63.00 SAR");
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("1 not sent");
  expect(screen.getByRole("button", { name: /Table 12/ })).not.toHaveTextContent("0.00 SAR");
  fireEvent.click(screen.getByRole("button", { name: "Tables" }));
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  expect(screen.getByText(/French Toast/)).toBeInTheDocument();
  expect(screen.getByTestId("pos-total")).toHaveTextContent("63.00 SAR");
  expect(screen.getByTestId("pos-total")).not.toHaveTextContent("0.00 SAR");
});

function openSharedTable(view) {
  fireEvent.click(view.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(view.getByRole("button", { name: "Open order" }));
}

function addToast(container, view) {
  const sweets = view.queryByRole("button", { name: "Sweets" });
  if (sweets) fireEvent.click(sweets);
  fireEvent.click(container.querySelector(".pos-product"));
  fireEvent.click(view.getByRole("button", { name: "Add to order" }));
}

test("a stale waiter tab cannot resurrect a removed line when it adds another", () => {
  const storage = memory();
  const clockStorage = memory();
  const tab1 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStageIn(within(tab1.container), "Rana", "12");
  const tab2 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:01:00")} />,
  );
  const tab1View = within(tab1.container);
  const tab2View = within(tab2.container);
  openSharedTable(tab2View);
  fireEvent.click(tab1View.getByRole("button", { name: "Remove French Toast" }));
  const sessionId = tab1View.getByTestId("waiter-pos").getAttribute("data-session");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId] || []).toHaveLength(0);
  addToast(tab2.container, tab2View);
  const saved = readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId] || [];
  expect(saved).toHaveLength(1);
  expect(saved.map((line) => line.localId)).not.toContain(
    JSON.parse(storage.getItem("nac-waiter-pos-drafts:v2")).records
      .flatMap((row) => row.tombstones || [])
      .map((row) => row.localId)[0],
  );
});

test("a delayed storage event still leaves only the line the stale tab added", () => {
  const storage = memory();
  const clockStorage = memory();
  const tab1 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStageIn(within(tab1.container), "Rana", "12");
  const tab2 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:01:00")} />,
  );
  const tab1View = within(tab1.container);
  const tab2View = within(tab2.container);
  openSharedTable(tab2View);
  fireEvent.click(tab1View.getByRole("button", { name: "Remove French Toast" }));
  addToast(tab2.container, tab2View);
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "nac-waiter-pos-drafts:v2" }));
  });
  const sessionId = tab2View.getByTestId("waiter-pos").getAttribute("data-session");
  const saved = readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId] || [];
  expect(saved).toHaveLength(1);
});

test("a malformed persisted draft name never reaches the ticket", () => {
  const storage = memory();
  const clockStorage = memory();
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  saveServiceSnapshot(storage, restaurant);
  storage.setItem("nac-waiter-pos-drafts:v2", JSON.stringify({
    v: 2,
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: opened.session.id,
      savedAt: Date.now(),
      lines: [{ localId: "bad-1", itemId: "toast", name: { invalid: true }, quantity: 1, price: 59 }],
    }],
  }));
  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:05:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  expect(screen.queryByText(/Not sent/)).not.toBeInTheDocument();
  expect(screen.getByTestId("waiter-pos")).toBeInTheDocument();
});

test("a failed draft read during send keeps the persisted lines", () => {
  const storage = memory();
  const clockStorage = memory();
  let failReads = 0;
  const flaky = {
    getItem: (key) => {
      if (key === "nac-waiter-pos-drafts:v2" && failReads > 0) {
        failReads -= 1;
        throw new Error("read failed");
      }
      return storage.getItem(key);
    },
    setItem: (key, value) => storage.setItem(key, value),
    removeItem: (key) => storage.removeItem(key),
  };
  const view = render(
    <WaiterPos lines={lines} storage={flaky} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStage("Rana", "12");
  const sessionId = screen.getByTestId("waiter-pos").getAttribute("data-session");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId]).toHaveLength(1);
  failReads = 1;
  fireEvent.click(screen.getByRole("button", { name: "Send to Kitchen" }));
  expect(screen.getByText("Could not read the saved check. Try send again.")).toBeInTheDocument();
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId]).toHaveLength(1);
  view.unmount();
  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:05:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open order" }));
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId]).toHaveLength(1);
});

test("a second draft read failure during send does not delete or rewrite the draft", () => {
  const storage = memory();
  const clockStorage = memory();
  let draftReads = 0;
  let writes = 0;
  let arm = false;
  const flaky = {
    getItem: (key) => {
      if (arm && key === "nac-waiter-pos-drafts:v2") {
        draftReads += 1;
        if (draftReads > 1) throw new Error("second read failed");
      }
      return storage.getItem(key);
    },
    setItem: (key, value) => {
      if (arm && key === "nac-waiter-pos-drafts:v2") writes += 1;
      storage.setItem(key, value);
    },
    removeItem: (key) => storage.removeItem(key),
  };
  render(
    <WaiterPos lines={lines} storage={flaky} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStage("Rana", "12");
  const sessionId = screen.getByTestId("waiter-pos").getAttribute("data-session");
  const before = storage.getItem("nac-waiter-pos-drafts:v2");
  arm = true;
  fireEvent.click(screen.getByRole("button", { name: "Send to Kitchen" }));
  expect(writes).toBe(0);
  expect(storage.getItem("nac-waiter-pos-drafts:v2")).toBe(before);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId]).toHaveLength(1);
});

test("a failed draft read during a table write does not wipe another table", () => {
  const storage = memory();
  const clockStorage = memory();
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "floor.khobar@nac.test",
    drafts: { "session-14": [{ localId: "table-14-line", itemId: "toast", name: "French Toast", quantity: 1, price: 59 }] },
    sessions: [{ id: "session-14", tableId: "khobar:14", branchId: "khobar", status: "open" }],
  });
  let failNext = false;
  let writes = 0;
  const flaky = {
    getItem: (key) => {
      if (failNext && key === "nac-waiter-pos-drafts:v2") {
        failNext = false;
        throw new Error("read failed");
      }
      return storage.getItem(key);
    },
    setItem: (key, value) => {
      writes += 1;
      storage.setItem(key, value);
    },
    removeItem: (key) => storage.removeItem(key),
  };
  render(
    <WaiterPos lines={lines} storage={flaky} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Rana" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Sweets" }));
  fireEvent.click(document.querySelector(".pos-product"));
  failNext = true;
  const writesBefore = writes;
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  expect(writes).toBe(writesBefore);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "floor.khobar@nac.test" })["session-14"]).toHaveLength(1);
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
});

test("a stale tab does not send or overwrite a remote quantity edit", () => {
  const storage = memory();
  const clockStorage = memory();
  const tab1 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  seatAndStageIn(within(tab1.container), "Rana", "12");
  const tab2 = render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:01:00")} />,
  );
  const tab1View = within(tab1.container);
  const tab2View = within(tab2.container);
  fireEvent.click(tab2View.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(tab2View.getByRole("button", { name: "Open order" }));
  fireEvent.click(tab1View.getByRole("button", { name: "Edit French Toast" }));
  fireEvent.click(tab1View.getByRole("button", { name: "Increase quantity" }));
  fireEvent.click(tab1View.getByRole("button", { name: "Update item" }));
  const sessionId = tab1View.getByTestId("waiter-pos").getAttribute("data-session");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId][0].quantity).toBe(2);
  fireEvent.click(tab2View.getByRole("button", { name: "Send to Kitchen" }));
  expect(tab2View.getByText("The check changed. Review the lines and send again.")).toBeInTheDocument();
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[sessionId][0].quantity).toBe(2);
  expect(tab2View.queryByText(/Kitchen · Sent/)).not.toBeInTheDocument();
  expect(tab2View.getByText(/2 × French Toast/)).toBeInTheDocument();
});

test("sending a check with a held item keeps the hold wording", () => {
  const storage = memory();
  const clockStorage = memory();
  render(
    <WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} staffId="waiter.khobar@nac.test" now={Date.parse("2026-11-08T10:00:00")} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Rana" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Sweets" }));
  fireEvent.click(document.querySelector(".pos-product"));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  fireEvent.click(document.querySelector(".pos-product"));
  fireEvent.click(screen.getByRole("button", { name: "Hold" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to Kitchen" }));
  expect(screen.getByText("Held items stay on the check until you remove the hold.")).toBeInTheDocument();
  expect(screen.queryByText("Some items were not accepted and stayed on the check.")).not.toBeInTheDocument();
  expect(screen.getByText("Table · Held")).toBeInTheDocument();
});

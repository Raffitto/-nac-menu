import { performServiceAction } from "../contracts";
import { createRestaurant } from "../model";
import {
  checkTotal,
  discountAttempt,
  kitchenLabel,
  MISSING_CONTRACT_ACTIONS,
  openTableOrder,
  placeTables,
  resolveStation,
  seatCaption,
  orderLineSummary,
  selectionError,
  sendStagedItems,
  sendToStation,
  DRAFT_KEY,
  readScopedWaiterDrafts,
  writeScopedWaiterDrafts,
  restoreWaiterDrafts,
  nextWaiterDraftId,
  readScopedWaiterDraftRecords,
  reconcileWaiterSendLines,
} from "./posActions";

const menu = [
  { id: "toast", name: "French Toast", price: 59, modifiers: [{ id: "honey", name: "Extra honey", price: 4 }], available: true },
];

test("start order seats one walk-in and does not open a second session", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const first = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  expect(first.ok).toBe(true);
  expect(first.created).toBe(true);
  expect(restaurant.state.sessions).toHaveLength(1);
  expect(restaurant.state.reservations[0]).toMatchObject({ partySize: 2, status: "seated" });
  expect(restaurant.state.guests[0].name).toBe("Rana");
  const second = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 4, guestName: "Other" });
  expect(second.created).toBe(false);
  expect(second.session.id).toBe(first.session.id);
  expect(second.order.id).toBe(first.order.id);
  expect(second.ticket.id).toBe(first.ticket.id);
  expect(restaurant.state.sessions).toHaveLength(1);
  expect(restaurant.state.reservations).toHaveLength(1);
});

test("an assigned table opens the existing seat", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const booked = performServiceAction(restaurant, "host", "reserve", [{ guestName: "Layla", partySize: 3, time: "19:30" }, 0]);
  performServiceAction(restaurant, "host", "assignTable", [booked.reservation.id, "khobar:12", restaurant.state.revision]);
  const opened = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 9, guestName: "Walk-in" });
  expect(opened.ok).toBe(true);
  expect(opened.created).toBe(true);
  expect(restaurant.state.guests.map((row) => row.name)).toEqual(["Layla"]);
  expect(restaurant.state.reservations[0].partySize).toBe(3);
  expect(restaurant.state.sessions).toHaveLength(1);
});

test("sending keeps the ticket and does not post a discount or a tax", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  const sent = sendStagedItems(restaurant, opened.session.id, [{
    itemId: "toast",
    quantity: 1,
    modifiers: [{ id: "honey", name: "Extra honey", price: 4 }],
    instructions: "Cut in half",
    course: "Table",
    price: 63,
  }]);
  expect(sent.ok).toBe(true);
  expect(sent.sameTicket).toBe(true);
  expect(sent.ticket.id).toBe(opened.ticket.id);
  expect(sent.order.id).toBe(opened.order.id);
  expect(sent.sent[0].item).toMatchObject({ itemId: "toast", price: 63, instructions: "Cut in half", quantity: 1 });
  expect(checkTotal(restaurant.state.orders[0].items, [])).toBe(63);
  expect(restaurant.state.bills).toHaveLength(0);
  expect(restaurant.state.orders[0].items[0].price).toBe(63);
  const revision = restaurant.state.revision;
  const discount = discountAttempt(restaurant);
  expect(discount.applied).toBe(false);
  expect(discount.unchanged).toBe(true);
  expect(restaurant.state.revision).toBe(revision);
});

test("kitchen and bar stay on one ticket and drinks are not posted", () => {
  const mixed = [
    { id: "toast", name: "French Toast", price: 59, modifiers: [{ id: "honey", name: "Extra honey", price: 4 }], available: true },
    { id: "eggs", name: "Shakshuka", price: 49, modifiers: [{ id: "pita", name: "Pita Bread", price: 6 }], available: true },
    { id: "juice", name: "Orange Juice", price: 22, modifiers: [], available: true },
    { id: "tea", name: "Breakfast Tea", price: 18, modifiers: [], available: true },
  ];
  const restaurant = createRestaurant({ branchId: "khobar", menu: mixed });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  const lines = [
    { localId: "a", itemId: "toast", quantity: 1, modifiers: [{ id: "honey" }], instructions: "Cut in half", station: "pass", price: 63 },
    { localId: "b", itemId: "eggs", quantity: 1, modifiers: [{ id: "pita" }], instructions: "", station: "pass", price: 55 },
    { localId: "c", itemId: "juice", quantity: 1, modifiers: [], instructions: "", station: "bar", price: 22 },
    { localId: "d", itemId: "tea", quantity: 2, modifiers: [], instructions: "", station: "bar", price: 36 },
  ];
  const kitchen = sendToStation(restaurant, opened.session.id, lines, "kitchen");
  expect(kitchen.ok).toBe(true);
  expect(kitchen.openedTicket).toBe(false);
  expect(kitchen.ticket.id).toBe(opened.ticket.id);
  expect(kitchen.sent.map((row) => row.item.itemId)).toEqual(["toast", "eggs"]);
  expect(kitchen.sent[0].item).toMatchObject({ instructions: "Cut in half", price: 63, station: "pass" });
  expect(kitchen.sent[1].item.price).toBe(55);
  expect(restaurant.state.tickets).toHaveLength(1);
  expect(restaurant.state.orders[0].items).toHaveLength(2);

  const drinksOnKitchen = sendToStation(restaurant, opened.session.id, lines.filter((line) => line.station === "bar"), "kitchen");
  expect(drinksOnKitchen.ok).toBe(false);
  expect(restaurant.state.orders[0].items).toHaveLength(2);

  const bar = sendToStation(restaurant, opened.session.id, lines.filter((line) => line.station === "bar"), "bar");
  expect(bar).toMatchObject({ ok: false, applied: false, reason: "bar_route_not_posted", tickets: 1, writes: 0 });
  expect(bar.held.map((line) => line.itemId)).toEqual(["juice", "tea"]);
  expect(restaurant.state.tickets.map((row) => row.id)).toEqual([opened.ticket.id]);
  expect(restaurant.state.orders[0].items).toHaveLength(2);

  const repeat = sendToStation(restaurant, opened.session.id, [], "kitchen");
  expect(repeat.reason).toBe("nothing_to_send");
  expect(restaurant.state.orders[0].items).toHaveLength(2);
});

test("a queued item without a ticket still reads as sent", () => {
  expect(kitchenLabel(null, "queued")).toBe("Sent");
});

test("a menu category does not assign a preparation station", () => {
  expect(resolveStation({ categorySlug: "drinks" })).toMatchObject({ station: null, reason: "station_not_configured" });
  expect(resolveStation({ categorySlug: "daytime", station: "pass" })).toMatchObject({ station: "pass", source: "configuration" });
  expect(resolveStation({ categorySlug: "drinks", station: "bar" })).toMatchObject({ station: "bar", source: "configuration" });
  expect(resolveStation({ name: "Special" })).toMatchObject({ station: null, reason: "station_not_configured" });
});

test("a zero guest count is refused before a session exists", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const refused = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 0, guestName: "Rana" });
  expect(refused).toMatchObject({ ok: false, reason: "party_size_invalid", writes: 0 });
  expect(restaurant.state.sessions).toHaveLength(0);
  expect(restaurant.state.reservations).toHaveLength(0);
});

test("indoor tables stay in separate cards", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const indoor = restaurant.state.tables.filter((row) => row.floorId === "indoor");
  const placed = placeTables(indoor);
  expect(placed).toHaveLength(indoor.length);
  const width = 1100;
  const height = 620;
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const dx = Math.abs(placed[i].left - placed[j].left) / 100 * width;
      const dy = Math.abs(placed[i].top - placed[j].top) / 100 * height;
      expect(dx < 100 && dy < 74).toBe(false);
    }
  }
});

test("2 Eggs Any Style cannot be added until one preparation is chosen", () => {
  const line = {
    modifiers: [
      { id: "fried", name: "Fried", price: 0, required: true, groupId: "egg_preparation", groupName: "Preparation", min: 1, max: 1 },
      { id: "scrambled", name: "Scrambled", price: 0, required: true, groupId: "egg_preparation", groupName: "Preparation", min: 1, max: 1 },
      { id: "bacon", name: "Beef Bacon", price: 19, required: false, groupId: "addons", max: 1 },
    ],
  };
  expect(selectionError(line, [])).toMatch(/Preparation/);
  expect(selectionError(line, ["fried", "bacon"])).toBeNull();
  expect(selectionError(line, ["fried", "scrambled"])).toMatch(/no more than 1/);
  expect(selectionError(line, ["fried", "bacon", "bacon"])).toMatch(/already selected/);
});

test("a persisted eggs line shows one unit price and does not repeat modifiers in the note", () => {
  const summary = orderLineSummary({
    name: "2 Eggs Any Style",
    quantity: 2,
    price: 100,
    modifiers: [
      { id: "fried", name: "Fried", price: 0 },
      { id: "f8bc8ee0-562c-47f5-821b-23714ad8aa5f", name: "Beef Bacon", price: 19 },
    ],
    instructions: "No salt · Fried · Beef Bacon",
  });
  expect(summary.unit).toBe(50);
  expect(summary.total).toBe(100);
  expect(summary.preparations.map((row) => row.name)).toEqual(["Fried"]);
  expect(summary.addons.map((row) => row.name)).toEqual(["Beef Bacon"]);
  expect(summary.addons[0].amount).toBe(19);
  expect(summary.instructions).toBe("No salt");
});

function memory() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const toastDraft = [{
  localId: "draft-1",
  itemId: "toast",
  name: "French Toast",
  quantity: 1,
  price: 59,
  modifiers: [],
  droppedModifiers: [],
  instructions: "",
  course: "Table",
  held: false,
}];

test("unsent drafts stay on their table, branch, and waiter", () => {
  const store = memory();
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": toastDraft },
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
  });

  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })).toEqual({
    "session-1": toastDraft,
  });
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "floor.khobar@nac.test" })).toEqual({});
  expect(readScopedWaiterDrafts(store, { branchId: "riyadh", userId: "waiter.khobar@nac.test" })).toEqual({});

  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "floor.khobar@nac.test",
    drafts: { "session-2": [{ localId: "draft-2", itemId: "toast", name: "French Toast", quantity: 2, price: 118 }] },
    sessions: [{ id: "session-2", tableId: "khobar:14", branchId: "khobar", status: "open" }],
  });
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })["session-1"]).toEqual(toastDraft);
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "floor.khobar@nac.test" })["session-2"][0].quantity).toBe(2);
});

test("legacy unscoped drafts are not restored onto a new check", () => {
  const store = memory();
  store.setItem(DRAFT_KEY, JSON.stringify({ "session-1": toastDraft }));
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })).toEqual({});
});

test("an open table keeps a new draft after an earlier item is served", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  restaurant.addItem(opened.session.id, { itemId: "toast", quantity: 1 });
  restaurant.setKitchenStatus(opened.order.id, "accepted");
  restaurant.setKitchenStatus(opened.order.id, "preparing");
  restaurant.setKitchenStatus(opened.order.id, "ready");
  restaurant.markServed(opened.order.id);
  const restored = restoreWaiterDrafts({
    state: restaurant.state,
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: opened.session.id,
      lines: toastDraft,
    }],
  });
  expect(restaurant.state.sessions[0].status).toBe("open");
  expect(restaurant.state.tickets[0].status).toBe("served");
  expect(restored[opened.session.id]).toEqual(toastDraft);
});

test("saving one table draft does not delete another table draft for the same waiter", () => {
  const store = memory();
  const sessions = [
    { id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" },
    { id: "session-2", tableId: "khobar:14", branchId: "khobar", status: "open" },
  ];
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-2": [{ localId: "draft-b", itemId: "toast", name: "French Toast", quantity: 2, price: 118, modifiers: [] }] },
    sessions,
  });
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": toastDraft },
    sessions,
  });
  const saved = readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" });
  expect(saved["session-1"]).toEqual(toastDraft);
  expect(saved["session-2"][0].quantity).toBe(2);
});

test("a failed draft read during write returns unavailable and does not replace storage", () => {
  const storage = memory();
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "floor.khobar@nac.test",
    drafts: { "session-14": [{ localId: "table-14-line", itemId: "toast", name: "French Toast", quantity: 1, price: 59 }] },
    sessions: [{ id: "session-14", tableId: "khobar:14", branchId: "khobar", status: "open" }],
  });
  const before = storage.getItem("nac-waiter-pos-drafts:v2");
  let writes = 0;
  const flaky = {
    getItem: () => { throw new Error("read failed"); },
    setItem: (key, value) => {
      writes += 1;
      storage.setItem(key, value);
    },
  };
  expect(writeScopedWaiterDrafts(flaky, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-12": toastDraft },
    sessions: [{ id: "session-12", tableId: "khobar:12", branchId: "khobar", status: "open" }],
  })).toEqual({ ok: false, reason: "storage_unavailable" });
  expect(writes).toBe(0);
  expect(storage.getItem("nac-waiter-pos-drafts:v2")).toBe(before);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "floor.khobar@nac.test" })["session-14"]).toHaveLength(1);
});

test("a storage quota error does not throw and leaves the caller able to keep the draft", () => {
  const store = {
    getItem: () => null,
    setItem: () => { throw new Error("QuotaExceededError"); },
  };
  expect(() => writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": toastDraft },
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
  })).not.toThrow();
  expect(writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": toastDraft },
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
  })).toEqual({ ok: false, reason: "storage_unavailable" });
});

test("legacy drafts without savedAt are stamped once and unchanged rewrites keep that stamp", () => {
  const store = memory();
  store.setItem("nac-waiter-pos-drafts:v2", JSON.stringify({
    v: 2,
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: "session-1",
      lines: toastDraft,
    }],
  }));
  const first = readScopedWaiterDraftRecords(store, 1_000);
  expect(first[0].savedAt).toBe(1_000);
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": toastDraft },
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
    now: 2_000,
  });
  const second = readScopedWaiterDraftRecords(store, 2_000);
  expect(second[0].savedAt).toBe(1_000);
  expect(readScopedWaiterDraftRecords(store, 1_000 + (24 * 60 * 60 * 1000) + 1)).toEqual([]);
});

test("draft line ids stay unique after restore", () => {
  const originalCrypto = global.crypto;
  global.crypto = { randomUUID: () => { throw new Error("no uuid"); } };
  const first = nextWaiterDraftId({ branchId: "khobar", userId: "waiter.khobar@nac.test", sessionId: "session-1" });
  const second = nextWaiterDraftId({ branchId: "khobar", userId: "waiter.khobar@nac.test", sessionId: "session-1" });
  global.crypto = originalCrypto;
  expect(first).not.toBe("draft-1");
  expect(second).not.toBe(first);
  expect(first.length).toBeLessThanOrEqual(80);
  expect(first).not.toContain("waiter.khobar@nac.test");
});

test("send reconcile keeps only displayed lines still in storage", () => {
  const kept = reconcileWaiterSendLines({
    localLines: [
      { ...toastDraft[0], localId: "never-sent-fixture" },
      { ...toastDraft[0], localId: "local-new" },
    ],
    storedLines: [],
    tombstoneIds: ["never-sent-fixture"],
    storageOk: true,
    unpersistedIds: ["local-new"],
  });
  expect(kept.conflict).toBe(true);
  expect(kept.lines.map((line) => line.localId)).toEqual(["local-new"]);
});

test("a stale tab delta cannot resurrect a line another tab removed", () => {
  const store = memory();
  const sessions = [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }];
  const lineA = toastDraft;
  const lineB = [{ ...toastDraft[0], localId: "draft-2" }];
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": lineA },
    sessions,
    baselines: { "session-1": [] },
  });
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": [] },
    sessions,
    baselines: { "session-1": lineA },
    tombstones: { "session-1": ["draft-1"] },
  });
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: { "session-1": [...lineA, ...lineB] },
    sessions,
    baselines: { "session-1": lineA },
  });
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })["session-1"]).toEqual(lineB);
});

test("malformed stored lines are dropped instead of restored", () => {
  const store = memory();
  store.setItem("nac-waiter-pos-drafts:v2", JSON.stringify({
    v: 2,
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: "session-1",
      savedAt: Date.now(),
      lines: [
        { localId: "bad-1", itemId: "toast", name: { invalid: true }, quantity: 1, price: 59 },
        { localId: "bad-2", itemId: "toast", name: "French Toast", quantity: 1, price: 59, course: { bad: true }, instructions: { bad: true }, droppedModifiers: "nope" },
        toastDraft[0],
      ],
    }],
  }));
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })["session-1"]).toEqual(toastDraft);
});

test("malformed modifiers are dropped instead of restored as bad values", () => {
  const store = memory();
  writeScopedWaiterDrafts(store, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: {
      "session-1": [{
        localId: "draft-1",
        itemId: "toast",
        name: "French Toast",
        quantity: 1,
        price: 59,
        modifiers: ["honey", null, { name: "no id" }, { id: "honey", name: "Extra honey", price: 4 }],
      }],
    },
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
  });
  expect(readScopedWaiterDrafts(store, { branchId: "khobar", userId: "waiter.khobar@nac.test" })["session-1"][0].modifiers).toEqual([
    { id: "honey", name: "Extra honey", price: 4 },
  ]);
});

test("split bills restore drafts only while the session and at least one bill stay open", () => {
  const lines = toastDraft;
  const base = {
    branchId: "khobar",
    sessions: [{ id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" }],
    orders: [{ id: "order-1", sessionId: "session-1", status: "open", items: [] }],
    tickets: [{ id: "ticket:order-1", orderId: "order-1", status: "queued" }],
  };
  const records = [{
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    tableId: "khobar:12",
    sessionId: "session-1",
    lines,
  }];
  const restore = (bills, sessionStatus = "open") => restoreWaiterDrafts({
    state: { ...base, sessions: [{ ...base.sessions[0], status: sessionStatus }], bills },
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    records,
  });
  expect(restore([
    { sessionId: "session-1", status: "open" },
    { sessionId: "session-1", status: "paid" },
  ])["session-1"]).toEqual(lines);
  expect(restore([
    { sessionId: "session-1", status: "paid" },
    { sessionId: "session-1", status: "open" },
  ])["session-1"]).toEqual(lines);
  expect(restore([
    { sessionId: "session-1", status: "paid" },
    { sessionId: "session-1", status: "paid" },
  ])).toEqual({});
  expect(restore([
    { sessionId: "session-1", status: "closed" },
    { sessionId: "session-1", status: "closed" },
  ])).toEqual({});
  expect(restore([{ sessionId: "session-1", status: "open" }], "closed")).toEqual({});
});

test("restoring drafts never recreates or changes a served, closed, or paid order", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  restaurant.addItem(opened.session.id, { itemId: "toast", quantity: 1 });
  restaurant.setKitchenStatus(opened.order.id, "accepted");
  restaurant.setKitchenStatus(opened.order.id, "preparing");
  restaurant.setKitchenStatus(opened.order.id, "ready");
  restaurant.markServed(opened.order.id);
  restaurant.openBill(opened.session.id);
  restaurant.pay(opened.session.id, { amount: restaurant.state.bills[0].total });
  restaurant.closeTable(opened.session.id);

  const before = JSON.stringify({
    sessions: restaurant.state.sessions,
    orders: restaurant.state.orders,
    bills: restaurant.state.bills,
    tables: restaurant.state.tables.map((row) => ({ id: row.id, status: row.status, sessionId: row.sessionId })),
  });
  const restored = restoreWaiterDrafts({
    stored: {
      [opened.session.id]: toastDraft,
    },
    state: restaurant.state,
    branchId: "khobar",
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: opened.session.id,
      lines: toastDraft,
    }],
    userId: "waiter.khobar@nac.test",
  });
  expect(restored).toEqual({});
  expect(JSON.stringify({
    sessions: restaurant.state.sessions,
    orders: restaurant.state.orders,
    bills: restaurant.state.bills,
    tables: restaurant.state.tables.map((row) => ({ id: row.id, status: row.status, sessionId: row.sessionId })),
  })).toBe(before);
  expect(restaurant.state.tables.find((row) => row.id === "khobar:12").status).toBe("open");
  expect(restaurant.state.orders[0].items).toHaveLength(1);
  expect(restaurant.state.orders[0].items[0].status).toBe("served");
});

test("a reused session id on another table does not inherit the previous draft", () => {
  const restored = restoreWaiterDrafts({
    state: {
      branchId: "khobar",
      sessions: [{ id: "session-1", tableId: "khobar:14", branchId: "khobar", status: "open" }],
      orders: [{ id: "order-1", sessionId: "session-1", status: "open", items: [] }],
      tickets: [{ id: "ticket:order-1", orderId: "order-1", status: "queued" }],
      bills: [],
    },
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    records: [{
      branchId: "khobar",
      userId: "waiter.khobar@nac.test",
      tableId: "khobar:12",
      sessionId: "session-1",
      lines: toastDraft,
    }],
  });
  expect(restored).toEqual({});
});

test("Khobar capacity stays unverified until a manager records it", () => {
  const restaurant = createRestaurant({ branchId: "khobar", menu });
  expect(seatCaption(restaurant.state.tables.find((row) => row.id === "khobar:12"))).toBe("Seats unverified");
  expect(MISSING_CONTRACT_ACTIONS.map((row) => row.id)).toEqual(
    expect.arrayContaining(["print", "voidItem", "correctItem", "discount", "tags", "course", "tax"]),
  );
});

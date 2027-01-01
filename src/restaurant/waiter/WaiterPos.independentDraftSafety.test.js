import { fireEvent, render, within, waitFor, act } from "@testing-library/react";
import { createRestaurant, saveServiceSnapshot } from "../model";
import { menuFromLines } from "./catalogueView";
import { DRAFT_SCOPE_KEY, openTableOrder, readScopedWaiterDrafts, writeScopedWaiterDrafts } from "./posActions";
import WaiterPos from "./WaiterPos";

jest.mock("../devApi/endpoint", () => ({
  restaurantApiBase: () => "https://fixture.invalid",
  usesHostedRestaurantAuth: () => true,
}));
const mockDevState = jest.fn();
const mockDevAct = jest.fn();
jest.mock("./devService", () => ({
  ...jest.requireActual("./devService"),
  devState: (...args) => mockDevState(...args),
  devAct: (...args) => mockDevAct(...args),
  devIntelligence: async () => ({ ok: false }),
  devListen: () => () => {},
  devToken: () => "",
}));

const lines = [{
  itemId: "toast", name: "French Toast", nameAr: "توست", price: 59,
  modifiers: [{ id: "honey", name: "Extra honey", price: 4 }], available: true,
  categoryId: "breakfast", categoryName: "Breakfast", categorySlug: "breakfast", station: "pass",
  categorySort: 2, sectionId: "sweets", sectionName: "Sweets", sectionSort: 1, image: null,
}];
const userId = "waiter.khobar@nac.test";
const scope = { branchId: "khobar", userId };
function memory() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
}
function stage(root) {
  const view = within(root);
  const sweets = view.queryByRole("button", { name: "Sweets" });
  if (sweets) fireEvent.click(sweets);
  fireEvent.click(root.querySelector(".pos-product"));
  fireEvent.click(root.querySelector(".pos-chip"));
  fireEvent.click(view.getByRole("button", { name: "Add to order" }));
}
function openTable(root) {
  const view = within(root);
  fireEvent.click(view.getByRole("button", { name: /Table 12,/ }));
  const open = view.queryByRole("button", { name: "Open order" });
  if (open) fireEvent.click(open);
  else {
    fireEvent.click(view.getByRole("button", { name: "Start order" }));
    fireEvent.click(view.getByRole("button", { name: "2" }));
    fireEvent.click(view.getByRole("button", { name: "Done" }));
  }
}
const draftLine = (extra = {}) => ({
  localId: "never-sent-fixture", itemId: "toast", name: "French Toast",
  quantity: 1, price: 59, unitPrice: 59, modifiers: [], droppedModifiers: [],
  instructions: "", course: "Table", station: "pass", held: false, seat: null,
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDevAct.mockResolvedValue({ ok: true, revision: 999, routed: true, stationName: "Kitchen" });
});

test("same waiter/table stale second tab cannot resurrect item removed by first", () => {
  const storage = memory(); const clocks = memory();
  const tab1 = render(<WaiterPos lines={lines} storage={storage} clockStorage={clocks} staffId={userId} />);
  openTable(tab1.container); stage(tab1.container);
  const id = within(tab1.container).getByTestId("waiter-pos").getAttribute("data-session");
  const removedId = readScopedWaiterDrafts(storage, scope)[id][0].localId;
  const tab2 = render(<WaiterPos lines={lines} storage={storage} clockStorage={clocks} staffId={userId} />);
  openTable(tab2.container);
  // Real storage events are queued to another tab; model the interval before B receives the event.
  fireEvent.click(within(tab1.container).getByRole("button", { name: "Remove French Toast" }));
  expect(readScopedWaiterDrafts(storage, scope)[id] || []).toHaveLength(0);
  stage(tab2.container);
  const persisted = readScopedWaiterDrafts(storage, scope)[id];
  expect(persisted.map((line) => line.localId)).not.toContain(removedId);
  expect(persisted).toHaveLength(1);
});

test.each([
  ["object-valued name", { name: { invalid: true } }],
  ["non-array droppedModifiers", { droppedModifiers: { invalid: true } }],
  ["object-valued course/instructions", { course: { invalid: true }, instructions: { invalid: true } }],
])("malformed %s stored line should not crash the opened waiter check", (_label, bad) => {
  const storage = memory(); const clocks = memory();
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 2, guestName: "Rana" });
  saveServiceSnapshot(storage, restaurant);
  storage.setItem(DRAFT_SCOPE_KEY, JSON.stringify({ v: 2, records: [{
    ...scope, tableId: opened.session.tableId, sessionId: opened.session.id, savedAt: Date.now(),
    lines: [draftLine(bad)],
  }] }));
  const candidate = render(<WaiterPos lines={lines} storage={storage} clockStorage={clocks} staffId={userId} />);
  expect(() => openTable(candidate.container)).not.toThrow();
});

test("stale hosted tab must not send a line already removed in another tab before storage event", async () => {
  const storage = memory(); const clocks = memory();
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 2, guestName: "Rana" });
  writeScopedWaiterDrafts(storage, {
    ...scope, sessions: restaurant.state.sessions,
    drafts: { [opened.session.id]: [draftLine()] },
  });
  mockDevState.mockResolvedValue({
    ok: true, role: "waiter", email: userId, revision: restaurant.state.revision, state: restaurant.state,
  });
  const tab1 = render(<WaiterPos lines={lines} storage={storage} clockStorage={clocks} databaseMode />);
  const tab2 = render(<WaiterPos lines={lines} storage={storage} clockStorage={clocks} databaseMode />);
  for (const tab of [tab1, tab2]) {
    const view = within(tab.container);
    await waitFor(() => expect(view.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument());
    fireEvent.click(view.getByRole("button", { name: "Orders" }));
    await waitFor(() => expect(view.getByRole("button", { name: /Table 12/ })).toHaveTextContent("1 not sent"));
    fireEvent.click(view.getByRole("button", { name: /Table 12/ }));
    expect(view.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument();
  }
  fireEvent.click(within(tab1.container).getByRole("button", { name: "Remove French Toast" }));
  expect(readScopedWaiterDrafts(storage, scope)[opened.session.id] || []).toHaveLength(0);
  // Still mounted, B's snapshot may be stale. No storage event has been dispatched.
  await act(async () => {
    fireEvent.click(within(tab2.container).getByRole("button", { name: "Send to Kitchen" }));
    await Promise.resolve();
  });
  expect(mockDevAct.mock.calls.filter((call) => call[0] === "addItem").map((call) => call[1][1].clientKey))
    .not.toContain("never-sent-fixture");
});

async function hostedCheck(storage, clockStorage, { seeded = true } = {}) {
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, { tableId: "khobar:12", partySize: 2, guestName: "Rana" });
  if (seeded) writeScopedWaiterDrafts(storage, { ...scope, sessions: restaurant.state.sessions, drafts: { [opened.session.id]: [draftLine()] } });
  mockDevState.mockResolvedValue({ ok: true, role: "waiter", email: userId, revision: restaurant.state.revision, state: restaurant.state });
  const mounted = render(<WaiterPos lines={lines} storage={storage} clockStorage={clockStorage} databaseMode />);
  const view = within(mounted.container);
  await waitFor(() => expect(view.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument());
  fireEvent.click(view.getByRole("button", { name: "Orders" }));
  await waitFor(() => expect(view.getByRole("button", { name: /Table 12/ })).toBeInTheDocument());
  fireEvent.click(view.getByRole("button", { name: /Table 12/ }));
  return { restaurant, opened, mounted, view };
}
const send = async (view) => {
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Send to Kitchen" }));
    await Promise.resolve();
  });
};
const addCalls = () => mockDevAct.mock.calls.filter((call) => call[0] === "addItem");

test("fresh valid persisted line still sends to hosted stub", async () => {
  const { view } = await hostedCheck(memory(), memory());
  await send(view);
  expect(addCalls().map((call) => call[1][1].clientKey)).toContain("never-sent-fixture");
});

test("new locally unsaved line still sends despite persistent draft write failure", async () => {
  const normal = memory();
  const storage = {
    ...normal,
    setItem: (key, value) => { if (key === DRAFT_SCOPE_KEY) throw new Error("quota"); normal.setItem(key, value); },
  };
  const { mounted, view } = await hostedCheck(storage, memory(), { seeded: false });
  stage(mounted.container);
  expect(view.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument();
  await send(view);
  expect(addCalls()).toHaveLength(1);
});

test("transient draft read failure must block send without deleting the valid draft", async () => {
  const normal = memory();
  let failNext = false;
  const storage = {
    ...normal,
    getItem: (key) => {
      if (key === DRAFT_SCOPE_KEY && failNext) { failNext = false; throw new Error("temporarily unavailable"); }
      return normal.getItem(key);
    },
  };
  const { view, opened } = await hostedCheck(storage, memory());
  failNext = true;
  await send(view);
  expect(addCalls()).toHaveLength(0);
  expect(readScopedWaiterDrafts(storage, scope)[opened.session.id] || []).toHaveLength(1);
  expect(view.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument();
});

test("hosted stale same-ID edit must not send outdated quantity before review", async () => {
  const storage = memory();
  const { view, opened, restaurant } = await hostedCheck(storage, memory());
  writeScopedWaiterDrafts(storage, {
    ...scope, sessions: restaurant.state.sessions,
    drafts: { [opened.session.id]: [draftLine({ quantity: 2, price: 118 })] },
    baselines: { [opened.session.id]: [draftLine()] },
  });
  expect(readScopedWaiterDrafts(storage, scope)[opened.session.id][0].quantity).toBe(2);
  await send(view);
  expect(addCalls()).toHaveLength(0);
});

test("transient read error permits reviewed retry and sends exactly one valid line", async () => {
  const normal = memory();
  let failNext = false;
  const storage = {
    ...normal,
    getItem: (key) => {
      if (key === DRAFT_SCOPE_KEY && failNext) { failNext = false; throw new Error("temporarily unavailable"); }
      return normal.getItem(key);
    },
  };
  const { view, opened } = await hostedCheck(storage, memory());
  failNext = true;
  await send(view);
  expect(addCalls()).toHaveLength(0);
  expect(readScopedWaiterDrafts(storage, scope)[opened.session.id] || []).toHaveLength(1);
  await send(view);
  expect(addCalls()).toHaveLength(1);
  expect(addCalls()[0][1][1]).toMatchObject({ clientKey: "never-sent-fixture", quantity: 1 });
});

test("remote content conflict updates displayed quantity, preserves storage and sends correct reviewed quantity", async () => {
  const storage = memory();
  const { view, opened, restaurant } = await hostedCheck(storage, memory());
  writeScopedWaiterDrafts(storage, {
    ...scope, sessions: restaurant.state.sessions,
    drafts: { [opened.session.id]: [draftLine({ quantity: 2, price: 118 })] },
    baselines: { [opened.session.id]: [draftLine()] },
  });
  await send(view);
  expect(addCalls()).toHaveLength(0);
  expect(view.getByTestId("pos-total")).toHaveTextContent("118.00 SAR");
  expect(readScopedWaiterDrafts(storage, scope)[opened.session.id][0].quantity).toBe(2);
  const stored = JSON.parse(storage.getItem(DRAFT_SCOPE_KEY)).records.find((r) => r.sessionId === opened.session.id);
  expect((stored.tombstones || []).map((r) => r.localId)).not.toContain("never-sent-fixture");
  await send(view);
  expect(addCalls()).toHaveLength(1);
  expect(addCalls()[0][1][1]).toMatchObject({ clientKey: "never-sent-fixture", quantity: 2 });
});

test("second storage read failure from one snapshot cannot be mistaken for removed draft", async () => {
  const normal = memory();
  let failAfter = null;
  const storage = {
    ...normal,
    getItem: (key) => {
      if (key === DRAFT_SCOPE_KEY && failAfter !== null) {
        failAfter -= 1;
        if (failAfter === 0) { failAfter = null; throw new Error("temporarily unavailable"); }
      }
      return normal.getItem(key);
    },
  };
  const { view, opened } = await hostedCheck(storage, memory());
  failAfter = 2;
  await send(view);
  if (!addCalls().length) {
    expect(readScopedWaiterDrafts(storage, scope)[opened.session.id] || []).toHaveLength(1);
    expect(view.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument();
  } else {
    expect(addCalls()).toHaveLength(1);
  }
});

test("storage read failure during draft write cannot wipe another waiter or table", () => {
  const normal = memory();
  let failNext = false;
  const storage = {
    ...normal,
    getItem: (key) => {
      if (key === DRAFT_SCOPE_KEY && failNext) { failNext = false; throw new Error("temporary read failure"); }
      return normal.getItem(key);
    },
  };
  const otherScope = { branchId: "khobar", userId: "other-waiter@nac.test" };
  const sessions = [
    { id: "session-1", tableId: "khobar:12", branchId: "khobar", status: "open" },
    { id: "session-other", tableId: "khobar:14", branchId: "khobar", status: "open" },
  ];
  writeScopedWaiterDrafts(storage, {
    ...otherScope, sessions,
    drafts: { "session-other": [draftLine({ localId: "other-user-line" })] },
  });
  failNext = true;
  const result = writeScopedWaiterDrafts(storage, {
    ...scope, sessions,
    drafts: { "session-1": [draftLine()] },
  });
  expect(readScopedWaiterDrafts(storage, otherScope)["session-other"] || []).toHaveLength(1);
  expect(result).toMatchObject({ ok: false, reason: "storage_unavailable" });
});

test("mounted current draft survives a temporary write-read error and another waiter remains intact", async () => {
  const normal = memory();
  let failNext = false;
  const storage = {
    ...normal,
    getItem: (key) => {
      if (key === DRAFT_SCOPE_KEY && failNext) { failNext = false; throw new Error("temporary read failure"); }
      return normal.getItem(key);
    },
  };
  const otherScope = { branchId: "khobar", userId: "other-waiter@nac.test" };
  writeScopedWaiterDrafts(storage, {
    ...otherScope,
    sessions: [{ id: "session-other", tableId: "khobar:14", branchId: "khobar", status: "open" }],
    drafts: { "session-other": [draftLine({ localId: "other-user-line" })] },
  });
  const { mounted, view } = await hostedCheck(storage, memory(), { seeded: false });
  const sweets = view.queryByRole("button", { name: "Sweets" });
  if (sweets) fireEvent.click(sweets);
  fireEvent.click(mounted.container.querySelector(".pos-product"));
  fireEvent.click(mounted.container.querySelector(".pos-chip"));
  failNext = true;
  fireEvent.click(view.getByRole("button", { name: "Add to order" }));
  expect(readScopedWaiterDrafts(storage, otherScope)["session-other"] || []).toHaveLength(1);
  expect(view.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument();
  expect(view.getByText("Not saved on this device.")).toBeInTheDocument();
  await send(view);
  expect(addCalls()).toHaveLength(1);
  expect(readScopedWaiterDrafts(storage, otherScope)["session-other"] || []).toHaveLength(1);
});

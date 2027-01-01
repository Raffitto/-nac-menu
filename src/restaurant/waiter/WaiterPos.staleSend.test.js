import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { createRestaurant } from "../model";
import { menuFromLines } from "./catalogueView";
import { openTableOrder, readScopedWaiterDrafts, writeScopedWaiterDrafts } from "./posActions";
import WaiterPos from "./WaiterPos";

jest.mock("../devApi/endpoint", () => ({
  restaurantApiBase: () => "https://fixture.invalid",
  usesHostedRestaurantAuth: () => true,
}));

const mockDevState = jest.fn();
const mockDevAct = jest.fn();
jest.mock("./devService", () => {
  const actual = jest.requireActual("./devService");
  return {
    ...actual,
    devState: (...args) => mockDevState(...args),
    devAct: (...args) => mockDevAct(...args),
    devIntelligence: async () => ({ ok: false }),
    devListen: () => () => {},
    devToken: () => "",
  };
});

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

async function mountHostedTab(storage, clockStorage, restaurant) {
  mockDevState.mockResolvedValue({
    ok: true,
    role: "waiter",
    email: "waiter.khobar@nac.test",
    revision: restaurant.state.revision,
    state: restaurant.state,
  });
  const view = render(
    <WaiterPos
      lines={lines}
      storage={storage}
      clockStorage={clockStorage}
      databaseMode
      now={Date.parse("2026-11-08T10:00:00")}
    />,
  );
  await waitFor(() => expect(within(view.container).getByRole("button", { name: /Table 12,/ })).toBeInTheDocument());
  return view;
}

async function staleSendCase({ delayedEvent }) {
  const storage = memory();
  const clockStorage = memory();
  const restaurant = createRestaurant({ branchId: "khobar", menu: menuFromLines(lines) });
  const opened = openTableOrder(restaurant, {
    tableId: "khobar:12",
    partySize: 2,
    guestName: "Rana",
    now: new Date("2026-11-08T10:00:00"),
  });
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "waiter.khobar@nac.test",
    drafts: {
      [opened.session.id]: [{
        localId: "never-sent-fixture",
        itemId: "toast",
        name: "French Toast",
        quantity: 1,
        price: 59,
      }],
    },
    sessions: restaurant.state.sessions,
  });
  mockDevAct.mockResolvedValue({ ok: true, revision: restaurant.state.revision + 1, state: restaurant.state });

  const tabA = await mountHostedTab(storage, clockStorage, restaurant);
  const tabB = await mountHostedTab(storage, clockStorage, restaurant);
  const tabAView = within(tabA.container);
  const tabBView = within(tabB.container);

  fireEvent.click(tabAView.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(tabAView.getByRole("button", { name: "Open order" }));
  fireEvent.click(tabBView.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(tabBView.getByRole("button", { name: "Open order" }));
  await waitFor(() => expect(tabAView.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument());
  await waitFor(() => expect(tabBView.getByRole("button", { name: "Remove French Toast" })).toBeInTheDocument());
  fireEvent.click(tabAView.getByRole("button", { name: "Remove French Toast" }));
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[opened.session.id] || []).toHaveLength(0);

  fireEvent.click(tabBView.getByRole("button", { name: "Send to Kitchen" }));
  if (delayedEvent) {
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "nac-waiter-pos-drafts:v2" }));
    });
  }

  const addItemKeys = mockDevAct.mock.calls
    .filter((call) => call[0] === "addItem")
    .map((call) => call[1]?.[1]?.clientKey);
  expect(addItemKeys).not.toContain("never-sent-fixture");
}

beforeEach(() => {
  mockDevState.mockReset();
  mockDevAct.mockReset();
});

test("a stale hosted tab never sends a line another tab removed", async () => {
  await staleSendCase({ delayedEvent: false });
});

test("a delayed storage event still blocks send of a line another tab removed", async () => {
  await staleSendCase({ delayedEvent: true });
});

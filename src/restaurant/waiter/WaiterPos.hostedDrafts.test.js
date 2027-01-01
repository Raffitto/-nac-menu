import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRestaurant } from "../model";
import { menuFromLines } from "./catalogueView";
import { openTableOrder, readScopedWaiterDrafts, writeScopedWaiterDrafts } from "./posActions";
import WaiterPos from "./WaiterPos";

jest.mock("../devApi/endpoint", () => ({
  restaurantApiBase: () => "https://fixture.invalid",
  usesHostedRestaurantAuth: () => true,
}));

const mockDevState = jest.fn();
jest.mock("./devService", () => {
  const actual = jest.requireActual("./devService");
  return {
    ...actual,
    devState: (...args) => mockDevState(...args),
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

test("hosted auth arriving after mount does not wipe or leak saved waiter drafts", async () => {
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
    drafts: { [opened.session.id]: [{ localId: "draft-1", itemId: "toast", name: "French Toast", quantity: 1, price: 63 }] },
    sessions: restaurant.state.sessions,
  });
  writeScopedWaiterDrafts(storage, {
    branchId: "khobar",
    userId: "waiter-terminal",
    drafts: { [opened.session.id]: [{ localId: "terminal-draft", itemId: "toast", name: "French Toast", quantity: 3, price: 177 }] },
    sessions: restaurant.state.sessions,
  });

  let release;
  mockDevState.mockImplementation(() => new Promise((resolve) => {
    release = () => resolve({
      ok: true,
      role: "waiter",
      email: "waiter.khobar@nac.test",
      revision: restaurant.state.revision,
      state: restaurant.state,
    });
  }));

  render(
    <WaiterPos
      lines={lines}
      storage={storage}
      clockStorage={clockStorage}
      databaseMode
      now={Date.parse("2026-11-08T10:05:00")}
    />,
  );

  expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[opened.session.id]).toHaveLength(1);

  release();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Orders" }));
  expect(screen.getByRole("button", { name: /Table 12/ })).toHaveTextContent("1 not sent");
  expect(screen.getByRole("button", { name: /Table 12/ })).not.toHaveTextContent("3 not sent");
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter.khobar@nac.test" })[opened.session.id][0].quantity).toBe(1);
  expect(readScopedWaiterDrafts(storage, { branchId: "khobar", userId: "waiter-terminal" })[opened.session.id][0].quantity).toBe(3);
});

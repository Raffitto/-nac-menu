import { fireEvent, render, screen, within } from "@testing-library/react";
import WaiterWorkspace from "./WaiterWorkspace";

function lines() {
  return [
    {
      itemId: "eggs",
      name: "2 Eggs Any Style",
      price: 31,
      categoryId: "brunch",
      categoryName: "Brunch",
      orderable: true,
      image: null,
      modifiers: [
        {
          id: "scrambled",
          name: "Scrambled",
          price: 0,
          groupId: "prep",
          groupName: "Preparation",
          required: true,
          min: 1,
          max: 1,
        },
        {
          id: "fried",
          name: "Fried",
          price: 0,
          groupId: "prep",
          groupName: "Preparation",
          required: true,
          min: 1,
          max: 1,
        },
      ],
    },
    {
      itemId: "toast",
      name: "French Toast",
      price: 59,
      categoryId: "brunch",
      categoryName: "Brunch",
      orderable: true,
      image: null,
      modifiers: [],
    },
    {
      itemId: "salad",
      name: "Garden Salad",
      price: 42,
      categoryId: "daytime",
      categoryName: "Daytime",
      orderable: true,
      image: null,
      modifiers: [],
    },
    {
      itemId: "water",
      name: "Still Water",
      price: 8,
      categoryId: "drinks",
      categoryName: "Drinks",
      orderable: true,
      image: null,
      modifiers: [],
    },
  ];
}

function menuFrom(rows) {
  return { lines: rows, rejected: 0, unavailable: 0 };
}

function restaurantFixture() {
  return {
    state: {
      branchId: "jeddah",
      revision: 1,
      floors: [{ id: "indoor", name: "Indoor" }],
      tables: [
        {
          id: "jeddah:35",
          label: "35",
          status: "occupied",
          active: true,
          removed: false,
          floorId: "indoor",
          sessionId: "session-1",
        },
      ],
      guests: [{ id: "guest-1", name: "SafariEight" }],
      reservations: [
        {
          id: "res-1",
          guestId: "guest-1",
          tableId: "jeddah:35",
          status: "seated",
          partySize: 8,
        },
      ],
      sessions: [{ id: "session-1", tableId: "jeddah:35", guestId: "guest-1", status: "open" }],
      orders: [{ id: "order-1", sessionId: "session-1", items: [] }],
      tickets: [],
      bills: [],
      payments: [],
      stations: [],
    },
  };
}

function renderPos(menuRows = lines()) {
  const restaurant = restaurantFixture();
  const view = render(
    <WaiterWorkspace
      restaurant={restaurant}
      dispatch={() => ({ ok: true })}
      report={() => {}}
      screen={{ clocks: {}, billRequests: {} }}
      setScreen={() => {}}
      menu={menuFrom(menuRows)}
      onRole={() => {}}
      layoutDoc={null}
    />,
  );
  return { ...view, restaurant };
}

test("menu refresh must not bounce the waiter out of a selected category", () => {
  const { rerender, restaurant } = renderPos();

  expect(screen.getByRole("button", { name: /Brunch \d+ items/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Brunch \d+ items/ }));
  expect(screen.getByRole("button", { name: /2 Eggs Any Style 31 SAR/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Daytime \d+ items/ })).not.toBeInTheDocument();

  // Simulate ServiceShell rebuild: same catalogue, new lines array identity (sync/clock).
  rerender(
    <WaiterWorkspace
      restaurant={{ ...restaurant, state: { ...restaurant.state, revision: 2 } }}
      dispatch={() => ({ ok: true })}
      report={() => {}}
      screen={{ clocks: {}, billRequests: {} }}
      setScreen={() => {}}
      menu={menuFrom(lines())}
      onRole={() => {}}
      layoutDoc={null}
    />,
  );

  expect(screen.getByRole("button", { name: /2 Eggs Any Style 31 SAR/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /French Toast 59 SAR/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Daytime \d+ items/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
});

test("menu refresh must keep an open product configuration dialog", () => {
  const { rerender, restaurant } = renderPos();

  fireEvent.click(screen.getByRole("button", { name: /Brunch/ }));
  fireEvent.click(screen.getByRole("button", { name: /2 Eggs Any Style 31 SAR/ }));
  const dialog = screen.getByRole("dialog", { name: /Configure 2 Eggs Any Style/ });
  expect(within(dialog).getByRole("radio", { name: /Scrambled/ })).toBeInTheDocument();

  rerender(
    <WaiterWorkspace
      restaurant={{ ...restaurant, state: { ...restaurant.state, revision: 3 } }}
      dispatch={() => ({ ok: true })}
      report={() => {}}
      screen={{ clocks: {}, billRequests: {} }}
      setScreen={() => {}}
      menu={menuFrom(lines())}
      onRole={() => {}}
      layoutDoc={null}
    />,
  );

  expect(screen.getByRole("dialog", { name: /Configure 2 Eggs Any Style/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /2 Eggs Any Style 31 SAR/ })).toBeInTheDocument();
});

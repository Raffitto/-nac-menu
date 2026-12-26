import { createRestaurant } from "./model";

test("a waiter opens a free table with covers", () => {
  const restaurant = createRestaurant({ branchId: "khobar" });
  const table = restaurant.state.tables.find((row) => row.status === "open" && row.label === "11")
    || restaurant.state.tables.find((row) => row.status === "open");
  const result = restaurant.openWalkIn({ tableId: table.id, partySize: 2 });
  expect(result.ok).toBe(true);
  expect(result.session.tableId).toBe(table.id);
  expect(restaurant.state.tables.find((row) => row.id === table.id).status).toBe("occupied");
  expect(restaurant.openWalkIn({ tableId: table.id, partySize: 0 }).reason).toBe("party_size_required");
});

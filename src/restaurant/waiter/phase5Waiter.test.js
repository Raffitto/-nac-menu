import { fireEvent, render, screen, within } from "@testing-library/react";
import WaiterPos from "./WaiterPos";

const lines = [{
  itemId: "toast",
  name: "French Toast",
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

function openCheck() {
  fireEvent.click(screen.getByRole("button", { name: /Table 12,/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start order" }));
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  fireEvent.change(screen.getByLabelText("Guest name"), { target: { value: "Rana" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
}

test("favorites stay above search and a chosen seat is shown on the staged line", () => {
  render(<WaiterPos lines={lines} storage={memory()} clockStorage={memory()} favoriteIds={["toast"]} now={Date.parse("2026-11-19T10:00:00")} />);
  openCheck();
  const favorites = screen.getByRole("group", { name: "Favorite products" });
  const search = screen.getByRole("search");
  expect(favorites.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Search products"), { target: { value: "zzz" } });
  expect(screen.getByRole("group", { name: "Favorite products" })).toBeInTheDocument();
  expect(favorites.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(within(favorites).getByRole("button", { name: /French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: "Seat 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  expect(screen.getByText(/Seat 2/)).toBeInTheDocument();
  expect(screen.getByText(/Not sent/)).toBeInTheDocument();
});

test("repeating the check stages the sent line and does not send it", () => {
  render(<WaiterPos lines={lines} storage={memory()} clockStorage={memory()} now={Date.parse("2026-11-19T10:00:00")} />);
  openCheck();
  fireEvent.click(screen.getByRole("button", { name: "Sweets" }));
  fireEvent.click(screen.getByRole("button", { name: /French Toast/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to Kitchen" }));
  expect(screen.getByText(/Kitchen · Sent/)).toBeInTheDocument();
  const revision = screen.getByTestId("waiter-pos").getAttribute("data-revision");
  fireEvent.click(screen.getByRole("button", { name: "Repeat check" }));
  expect(screen.getByText(/not sent until you send it/i)).toBeInTheDocument();
  expect(screen.getAllByText(/Not sent/)).toHaveLength(1);
  expect(screen.getByText(/Kitchen · Sent/)).toBeInTheDocument();
  expect(screen.getByTestId("waiter-pos")).toHaveAttribute("data-revision", revision);
  fireEvent.click(screen.getByRole("button", { name: "Previous visit" }));
  expect(screen.getByText(/No prior order is recorded for this guest/)).toBeInTheDocument();
});

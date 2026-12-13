import { rememberTicketIds, shouldPlayKitchenAlert, unseenKitchenLines, unseenKitchenTickets } from "./kitchenAlerts";
import { kitchenLineControlName, kitchenLineToken } from "./kitchenLine";

test("a refreshed kitchen does not treat an already alerted ticket as new", () => {
  const tickets = [
    { id: "order-1", status: "queued" },
    { id: "order-2", status: "queued" },
    { id: "order-3", status: "ready" },
  ];
  expect(unseenKitchenTickets(tickets, ["order-1"]).map((ticket) => ticket.id)).toEqual(["order-2"]);
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
  };
  const remembered = rememberTicketIds(storage, "nac-kds-alerted", ["order-1"], ["order-2"]);
  expect(unseenKitchenTickets(tickets, remembered)).toEqual([]);
});

test("identical dishes keep separate line names and a muted kitchen does not chime", () => {
  const first = { id: "11111111-1111-1111-1111-11111111aaaa", name: "Olives", status: "queued", course: "Starter", modifiers: [], instructions: "" };
  const second = { id: "22222222-2222-2222-2222-22222222bbbb", name: "Olives", status: "preparing", course: "Main", modifiers: [{ name: "Chilli" }], instructions: "No salt" };
  expect(kitchenLineToken(first.id)).not.toBe(kitchenLineToken(second.id));
  const left = kitchenLineControlName("Prepare", first, "Table 27");
  const right = kitchenLineControlName("Prepare", second, "Table 27");
  expect(left).not.toBe(right);
  expect(left).toContain("line aaaa");
  expect(left).toContain("queued");
  expect(left).toContain("Starter");
  expect(left).toContain("no modifiers");
  expect(right).toContain("line bbbb");
  expect(right).toContain("Chilli");
  expect(right).toContain("No salt");
  expect(right).toContain("Main");
  const lines = [first, { ...second, status: "queued" }];
  expect(unseenKitchenLines(lines, ["line:11111111-1111-1111-1111-11111111aaaa"]).map((item) => item.id)).toEqual([second.id]);
  expect(shouldPlayKitchenAlert({ soundOn: true, muted: true, unseenIds: ["line:1"] })).toBe(false);
  expect(shouldPlayKitchenAlert({ soundOn: false, muted: false, unseenIds: ["line:1"] })).toBe(false);
  expect(shouldPlayKitchenAlert({ soundOn: true, muted: false, unseenIds: [] })).toBe(false);
  expect(shouldPlayKitchenAlert({ soundOn: true, muted: false, unseenIds: ["line:1"] })).toBe(true);
});

import { audience, canChangeTask, planSection, readyEventKind } from "./routing";

const staff = [
  { email: "waiter.khobar@nac.test", branchId: "khobar", duties: ["waiter"] },
  { email: "runner.khobar@nac.test", branchId: "khobar", duties: ["food_runner"] },
  { email: "cleaner.khobar@nac.test", branchId: "khobar", duties: ["cleaner"] },
  { email: "host.khobar@nac.test", branchId: "khobar", duties: ["receptionist"] },
  { email: "waiter.riyadh@nac.test", branchId: "riyadh", duties: ["waiter"] },
  { email: "floor.khobar@nac.test", branchId: "khobar", duties: ["waiter", "food_runner"] },
];

test("a seated guest notifies the section waiter and not another branch", () => {
  const people = audience({
    staff,
    assignments: [{ email: "waiter.khobar@nac.test", branchId: "khobar", tableIds: ["khobar:23"], kind: "primary" }],
    event: { kind: "guest_seated", branchId: "khobar", tableId: "khobar:23" },
  });
  expect(people.map((row) => row.email)).toEqual(["waiter.khobar@nac.test", "host.khobar@nac.test"]);
  expect(people.some((row) => row.email.includes("riyadh"))).toBe(false);
});

test("food ready reaches the assigned waiter and food runner only", () => {
  const people = audience({
    staff,
    assignments: [
      { email: "waiter.khobar@nac.test", branchId: "khobar", tableIds: ["khobar:23"], kind: "primary" },
      { email: "runner.khobar@nac.test", branchId: "khobar", tableIds: ["khobar:23"], kind: "primary" },
      { email: "floor.khobar@nac.test", branchId: "khobar", tableIds: ["khobar:23"], kind: "backup" },
    ],
    event: { kind: "food_ready", branchId: "khobar", tableId: "khobar:23" },
  });
  expect(people.map((row) => `${row.email}:${row.duty}`)).toEqual([
    "waiter.khobar@nac.test:waiter",
    "runner.khobar@nac.test:food_runner",
  ]);
});

test("stations map to food, drinks, and dessert events", () => {
  expect(readyEventKind("kitchen")).toBe("food_ready");
  expect(readyEventKind("Bar")).toBe("drinks_ready");
  expect(readyEventKind("dessert")).toBe("dessert_ready");
});

test("a cleaner can accept a clean and a cashier cannot", () => {
  const task = { branchId: "khobar", kind: "clean_table", status: "requested", requesterEmail: "waiter.khobar@nac.test", assigneeEmail: null };
  expect(canChangeTask({ actor: { email: "cleaner.khobar@nac.test", branchId: "khobar", duties: ["cleaner"] }, task, to: "accepted" })).toBe(true);
  expect(canChangeTask({ actor: { email: "cashier.khobar@nac.test", branchId: "khobar", duties: ["cashier"] }, task, to: "accepted" })).toBe(false);
  expect(canChangeTask({ actor: { email: "cleaner.riyadh@nac.test", branchId: "riyadh", duties: ["cleaner"] }, task, to: "accepted" })).toBe(false);
});

test("sections use published tables and reject invented ones", () => {
  expect(planSection({
    name: "Terrace",
    tableIds: ["khobar:23"],
    publishedTableIds: ["khobar:23", "khobar:24"],
    assignments: [{ email: "waiter.khobar@nac.test", kind: "primary" }],
  }).ok).toBe(true);
  expect(planSection({
    name: "Terrace",
    tableIds: ["khobar:999"],
    publishedTableIds: ["khobar:23"],
    assignments: [],
  }).reason).toBe("table_not_published");
});

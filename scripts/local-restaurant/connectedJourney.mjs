/**
 * Local multi-account NAC OS 3.0 journey. Synthetic Khobar data only.
 * Run while the demo API is on 127.0.0.1:4197.
 */
const base = process.env.LOCAL_API_ORIGIN || "http://127.0.0.1:4197";

async function call(path, body, token, method = "POST") {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: method === "GET" ? undefined : JSON.stringify(body || {}),
  });
  const json = await response.json();
  if (!response.ok && json?.ok !== false) json.ok = false;
  json.status = response.status;
  return json;
}

async function sign(email, role) {
  const result = await call("/demo-session", { email, role });
  if (!result.token) throw new Error(`sign-in failed for ${role}: ${result.reason}`);
  return result.token;
}

function kinds(box) {
  return (box.notifications || []).map((row) => row.kind);
}

const report = [];
function step(name, ok, detail) {
  report.push({ name, ok, detail });
  if (!ok) throw new Error(`${name}: ${detail}`);
}

const manager = await sign("manager.khobar@nac.test", "manager");
const host = await sign("host.khobar@nac.test", "host");
const waiter = await sign("waiter.khobar@nac.test", "waiter");
const kitchen = await sign("kitchen.khobar@nac.test", "kitchen");
const runner = await sign("runner.khobar@nac.test", "food_runner");
const cleaner = await sign("cleaner.khobar@nac.test", "cleaner");
const cashier = await sign("cashier.khobar@nac.test", "cashier");

const state = await call("/state", null, host, "GET");
const open = (state.state?.tables || []).find((table) => table.status === "open" && table.active !== false && !table.removed);
step("open table", Boolean(open), open?.label || "none");

const section = await call("/connected/sections", {
  name: `Service ${open.label}`,
  tableIds: [open.id],
  assignments: [
    { email: "waiter.khobar@nac.test", kind: "primary" },
    { email: "runner.khobar@nac.test", kind: "primary" },
    { email: "cleaner.khobar@nac.test", kind: "backup" },
  ],
}, manager);
step("section", section.ok === true, section.reason || section.sectionId);

const denied = await call("/connected/sections", { name: "Nope", tableIds: [open.id], assignments: [] }, waiter);
step("waiter cannot define a section", denied.ok === false, denied.reason);

const reserved = await call("/act", {
  action: "reserve",
  payload: { guestName: "Connected Guest", partySize: 2, time: "21:00" },
}, host);
const reservationId = reserved.reservation?.id || reserved.state?.reservations?.slice(-1)[0]?.id;
step("reservation", Boolean(reservationId), reservationId || reserved.reason);
await call("/act", { action: "markArrived", payload: [reservationId] }, host);
const seated = await call("/act", { action: "seatParty", payload: [reservationId, open.id, []] }, host);
const sessionId = seated.sessionId || seated.state?.sessions?.find((row) => row.tableId === open.id && row.status === "open")?.id;
step("seated", Boolean(sessionId), sessionId || seated.reason);

const waiterBox = await call("/connected/inbox", {}, waiter);
step("waiter notified of seating", kinds(waiterBox).includes("guest_seated"), kinds(waiterBox).join(","));

const items = [
  ["cd773179-5772-4539-97bd-c4790a0f5908", "olives"],
  ["645257f0-d51e-45ea-bdb4-5fc21e77a6d1", "cortado"],
  ["c3a0f220-da20-471a-bab3-2474c72e3ae0", "brownie"],
];
for (const [itemId, name] of items) {
  const added = await call("/act", { action: "addItem", payload: [sessionId, { itemId, quantity: 1, clientKey: `connected-${name}` }] }, waiter);
  step(`order ${name}`, added.ok !== false, added.reason || "sent");
}

const after = await call("/state", null, kitchen, "GET");
const order = (after.state?.orders || []).find((row) => row.sessionId === sessionId || row.id === `order-${reservationId}`);
const stations = [...new Set((order?.items || []).map((item) => item.station).filter(Boolean))];
step("stations received items", stations.length > 0, stations.join(",") || "none");
for (const station of stations) {
  const ready = await call("/act", {
    action: "setKitchenStatus",
    payload: [order.id, "ready", station],
  }, kitchen);
  step(`ready ${station}`, ready.ok !== false, ready.reason || "ready");
  const served = await call("/act", {
    action: "setKitchenStatus",
    payload: [order.id, "served", station],
  }, kitchen);
  step(`served ${station}`, served.ok !== false, served.reason || "served");
}

const food = await call("/connected/inbox", {}, waiter);
const runnerBox = await call("/connected/inbox", {}, runner);
step("waiter saw food ready", kinds(food).includes("food_ready"), kinds(food).join(","));
step("runner saw food ready", kinds(runnerBox).includes("food_ready"), kinds(runnerBox).join(","));

const collect = await call("/connected/tasks", {
  kind: "collect_food",
  tableId: open.id,
  assigneeEmail: "runner.khobar@nac.test",
  location: `Table ${open.label}`,
}, waiter);
step("collect task", collect.ok === true, collect.reason || collect.taskId);
let runnerTasks = await call("/connected/inbox", {}, runner);
let task = (runnerTasks.tasks || []).find((row) => row.id === collect.taskId);
for (const to of ["accepted", "in_progress", "completed"]) {
  const moved = await call("/connected/tasks/transition", { taskId: task.id, to }, runner);
  step(`runner ${to}`, moved.ok === true, moved.reason || to);
}

const clean = await call("/connected/tasks", {
  kind: "clean_table",
  tableId: open.id,
  location: `Table ${open.label}`,
  priority: "high",
}, waiter);
step("cleaner requested", clean.ok === true, clean.reason || clean.taskId);
const cashierClean = await call("/connected/tasks/transition", { taskId: clean.taskId, to: "accepted" }, cashier);
step("cashier cannot accept cleaning", cashierClean.ok === false, cashierClean.reason);
let cleanTask = clean.taskId;
for (const to of ["accepted", "in_progress", "completed"]) {
  const moved = await call("/connected/tasks/transition", { taskId: cleanTask, to, notes: "Table cleaned" }, cleaner);
  step(`cleaner ${to}`, moved.ok === true, moved.reason || to);
}

const bill = await call("/act", { action: "openBill", payload: [sessionId] }, cashier);
step("bill opened", bill.ok !== false, bill.reason || "open");
const openedState = await call("/state", null, cashier, "GET");
const openBill = (openedState.state?.bills || []).find((row) => row.sessionId === sessionId && row.status === "open");
const amount = Number(openBill?.outstanding);
step("bill amount", Number.isFinite(amount) && amount > 0, String(openBill?.outstanding));
const paid = await call("/act", {
  action: "recordSimulatedPayment",
  payload: [{}, { billId: openBill.id, sessionId, tender: "card", amount: amount.toFixed(2), idempotencyKey: `connected-${sessionId}` }],
}, cashier);
step("simulated payment", paid.ok !== false && paid.paymentCaptured === false, paid.reason || "recorded");
const finalized = await call("/act", { action: "finalizeBill", payload: { billId: openBill.id } }, cashier);
step("bill finalized", finalized.ok !== false, finalized.reason || "final");
const paidBox = await call("/connected/inbox", {}, cashier);
step("cashier saw payment completed", kinds(paidBox).includes("payment_completed"), kinds(paidBox).join(","));

const left = await call("/act", { action: "markLeft", payload: [reservationId, "cleaning"] }, host);
step("guest left", left.ok !== false, left.reason || "left");
const hostBox = await call("/connected/inbox", {}, host);
step("reception saw the table vacated", kinds(hostBox).includes("table_vacated"), kinds(hostBox).join(","));
const cleanerBox = await call("/connected/inbox", {}, cleaner);
const departure = (cleanerBox.tasks || []).find((row) => row.kind === "clean_table" && row.status !== "completed" && row.table_id === open.id);
step("departure cleaning was requested", Boolean(departure), departure?.status || "missing");
for (const to of ["accepted", "in_progress", "completed"]) {
  const moved = await call("/connected/tasks/transition", { taskId: departure.id, to, notes: "Ready for the next guest" }, cleaner);
  step(`departure ${to}`, moved.ok === true, moved.reason || to);
}
const readyBox = await call("/connected/inbox", {}, host);
step("reception saw the table ready", kinds(readyBox).includes("table_ready"), kinds(readyBox).join(","));

const managerBox = await call("/connected/inbox", {}, manager);
const seen = new Set(kinds(managerBox));
step("manager can read the operation", managerBox.ok === true && (managerBox.tasks || []).length > 0, [...seen].join(","));

const again = await call("/connected/inbox", {}, waiter);
const seatedCount = (again.notifications || []).filter((row) => row.kind === "guest_seated" && row.session_id === sessionId).length;
step("seating notice was not duplicated", seatedCount === 1, String(seatedCount));

console.log(JSON.stringify({ ok: report.every((row) => row.ok), table: open.label, sessionId, stations, steps: report.length }, null, 2));

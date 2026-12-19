/**
 * Management demo verification against the local journey database.
 * Arrives → seats → orders → kitchen → cashier pay/split → VAT settle → close → reset.
 * No real payments. No production writes.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envPath = path.join(root, "scripts/local-restaurant/.env");
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const api = process.env.JOURNEY_API || `http://127.0.0.1:${process.env.LOCAL_API_PORT || 4197}`;
const password = process.env.LOCAL_DEV_PASSWORD || "local-dev";
const olives = "cd773179-5772-4539-97bd-c4790a0f5908";
const eggs = "7b879a69-8d4d-4853-8bea-544266c9cf61";
const stamp = String(Date.now()).slice(-6);
const guestName = `Demo ${stamp}`;
const steps = [];

function record(name, ok, detail) {
  steps.push({ name, ok, detail });
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}\n`);
  if (!ok) throw new Error(`${name}: ${detail || "failed"}`);
}

async function call(pathname, token, body) {
  const response = await fetch(api + pathname, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return response.json();
}

async function main() {
  const health = await call("/health");
  record("local API health", health.ok === true && health.db === "up" && health.production === false);
  record("local demo bypass active", health.demo === true, "LOCAL_RESTAURANT_DEMO=1");

  const pilot = await call("/pilot-status");
  record(
    "pilot switches stay off",
    pilot.restaurantPilot === false && pilot.guestOrdering === false && pilot.guestPayments === false,
  );

  const host = await call("/login", null, { email: "host.khobar@nac.test", password, role: "host" });
  const waiter = await call("/login", null, { email: "waiter.khobar@nac.test", password, role: "waiter" });
  const kitchen = await call("/login", null, { email: "kitchen.khobar@nac.test", password, role: "kitchen" });
  const cashier = await call("/login", null, { email: "cashier.khobar@nac.test", password, role: "cashier" });
  const manager = await call("/login", null, { email: "manager.khobar@nac.test", password, role: "manager" });
  record("demo staff sign-in", [host, waiter, kitchen, cashier, manager].every((row) => row.ok));

  const cleared = await call("/act", manager.token, { action: "resetDemo", payload: {} });
  record("manager resets demonstration data", cleared.ok === true && cleared.demoReset === true && Boolean(cleared.state));
  record(
    "reset leaves floor tables and no open service",
    (cleared.state.tables || []).length >= 2
      && (cleared.state.sessions || []).length === 0
      && (cleared.state.reservations || []).length === 0,
    `${(cleared.state.tables || []).length} tables`,
  );

  const reserved = await call("/act", host.token, {
    action: "reserve",
    payload: { guestName, phone: `05${stamp}88`, partySize: 2, date: "2026-11-16", time: "19:30" },
  });
  record("host creates reservation", reserved.ok === true, reserved.reservation?.id);
  const reservationId = reserved.reservation.id;
  await call("/act", host.token, { action: "markArrived", payload: reservationId });
  const free = (await call("/state", host.token)).state.tables.find((table) => table.active !== false && !table.removed);
  const seated = await call("/act", host.token, { action: "assignTable", payload: [reservationId, free.id] });
  record("host seats guest", seated.ok === true, free.label);

  const opened = await call("/act", waiter.token, { action: "openSession", payload: free.id });
  record("waiter opens session", opened.ok === true);
  const sessionId = `session-${reservationId}`;
  const first = await call("/act", waiter.token, {
    action: "addItem",
    payload: [sessionId, { itemId: olives, quantity: 1, modifierIds: [], instructions: "", clientKey: `demo-olives-${stamp}` }],
  });
  const second = await call("/act", waiter.token, {
    action: "addItem",
    payload: [sessionId, { itemId: eggs, quantity: 1, modifierIds: ["fried"], instructions: "No salt", clientKey: `demo-eggs-${stamp}` }],
  });
  record("waiter sends NAC catalogue items", first.ok === true && second.ok === true);

  const kitchenState = await call("/state", kitchen.token);
  const order = kitchenState.state.orders.find((row) => row.sessionId === sessionId);
  const olive = order.items.find((item) => item.name === "Olives");
  const egg = order.items.find((item) => /Eggs/i.test(item.name));
  record("kitchen receives order", Boolean(olive && egg), `${olive?.price} / ${egg?.price}`);
  record("immutable price snapshots present", Number.isInteger(olive?.priceMinor) && Number.isInteger(egg?.priceMinor));
  record("demo stations routed items", Boolean(olive.station) && Boolean(egg.station), `${olive.station}/${egg.station}`);

  const prepOlive = await call("/act", kitchen.token, { action: "setItemStatus", payload: [olive.id, "preparing"] });
  const readyOlive = await call("/act", kitchen.token, { action: "setItemStatus", payload: [olive.id, "ready"] });
  const prepEgg = await call("/act", kitchen.token, { action: "setItemStatus", payload: [egg.id, "preparing"] });
  const readyEgg = await call("/act", kitchen.token, { action: "setItemStatus", payload: [egg.id, "ready"] });
  record(
    "kitchen marks items ready",
    prepOlive.ok && readyOlive.ok && prepEgg.ok && readyEgg.ok,
    [prepOlive.reason, readyOlive.reason, prepEgg.reason, readyEgg.reason].filter(Boolean).join(",") || "ok",
  );
  const ready = await call("/state", waiter.token);
  const readyItems = ready.state.orders.find((row) => row.sessionId === sessionId).items;
  record("waiter sees ready statuses", readyItems.every((item) => item.status === "ready"));

  const bill = await call("/act", cashier.token, { action: "openBill", payload: sessionId });
  record("cashier opens bill", bill.ok === true);
  const denied = await call("/act", cashier.token, {
    action: "discountBill",
    payload: { billId: `bill:${sessionId}`, basis: "percent", value: 10, reason: "Cashier attempt", idempotencyKey: `deny-${stamp}` },
  });
  record("cashier discount rejected", denied.reason === "role_forbidden", denied.reason);

  const discount = await call("/act", manager.token, {
    action: "discountBill",
    payload: { billId: `bill:${sessionId}`, basis: "amount", value: 5, reason: "Demo manager discount", idempotencyKey: `discount-${stamp}` },
  });
  record("manager records discount", discount.ok === true);

  const dueState = await call("/state", cashier.token);
  const openBill = dueState.state.bills.find((row) => row.id === `bill:${sessionId}`);
  const due = openBill.outstanding;
  record("outstanding after discount", Number.isFinite(due) && due > 0, `${due} SAR`);

  const half = Math.round((due / 2) * 100) / 100;
  const rest = Math.round((due - half) * 100) / 100;
  const pay1 = await call("/act", cashier.token, {
    action: "recordSimulatedPayment",
    payload: { billId: `bill:${sessionId}`, sessionId, amount: half, tender: "cash", idempotencyKey: `pay-cash-${stamp}` },
  });
  const pay2 = await call("/act", cashier.token, {
    action: "recordSimulatedPayment",
    payload: { billId: `bill:${sessionId}`, sessionId, amount: rest, tender: "card", idempotencyKey: `pay-card-${stamp}` },
  });
  record("split simulated payments recorded", pay1.ok === true && pay2.ok === true, `${half} + ${rest}`);

  const settled = await call("/act", cashier.token, {
    action: "finalizeBill",
    payload: { billId: `bill:${sessionId}` },
  });
  record("cashier settles simulated balance", settled.ok === true);
  record(
    "VAT recorded on settlement",
    settled.bill?.tax_treatment === "inclusive" && Number.isInteger(settled.bill?.vat_minor),
    `VAT ${settled.bill?.vat_minor} halalas`,
  );

  const closed = await call("/act", cashier.token, { action: "closeTable", payload: sessionId });
  const history = await call("/state", manager.token);
  const visit = history.state.visits.find((row) => row.sessionId === sessionId);
  record("table closed and visit retained", closed.ok === true && Boolean(visit), visit ? `${visit.total} SAR` : "missing");
  record("transaction history visible to manager", (history.state.payments || []).length >= 2);

  const resetAgain = await call("/act", manager.token, { action: "resetDemo", payload: {} });
  const clean = await call("/state", host.token);
  record(
    "demo reset clears the walkthrough",
    resetAgain.ok === true
      && (clean.state.sessions || []).length === 0
      && (clean.state.reservations || []).length === 0
      && (clean.state.payments || []).length === 0,
  );

  process.stdout.write(`demo journey steps ${steps.length}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exit(1);
});

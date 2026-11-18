/**
 * One dining session, four order rounds, four simulated payments.
 * Amounts are real catalogue prices. The bill finalizer is not bypassed.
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
  json.status = response.status;
  return json;
}

function fail(name, detail) {
  throw new Error(`${name}: ${detail}`);
}

const host = (await call("/demo-session", { email: "host.khobar@nac.test", role: "host" })).token;
const waiter = (await call("/demo-session", { email: "waiter.khobar@nac.test", role: "waiter" })).token;
const cashier = (await call("/demo-session", { email: "cashier.khobar@nac.test", role: "cashier" })).token;
const manager = (await call("/demo-session", { email: "manager.khobar@nac.test", role: "manager" })).token;
const state = await call("/state", null, host, "GET");
const open = (state.state?.tables || []).find((table) => table.status === "open" && table.active !== false);
if (!open) fail("open table", "none");
const codes = await call("/connected/qr", { action: "list" }, manager);
const code = codes.codes.find((row) => row.tableId === open.id);
if (!code?.svg?.includes("<svg") || !code.url.includes("nac-qr=local")) fail("qr image", "missing");
const verified = await call("/connected/qr", { action: "verify", code: code.url.split("nac-table=")[1] }, manager);
if (verified.label !== open.label) fail("scan verification", verified.reason || verified.label);

const stamp = Date.now();
const welcome = await call("/guest/self/welcome", { code: code.url.split("nac-table=")[1], name: "Guest A", partySize: 2 });
if (!welcome.token) fail("welcome", welcome.reason);
const steak = await call("/guest/self/line", {
  token: welcome.token,
  itemId: "885a84ea-59e4-419c-8e59-527e83f771cf",
  name: "Black Angus Steak Au Poivre",
  modifierNames: ["House Salad"],
  quantity: 1,
  clientKey: "round-steak",
});
if (steak.lineMinor !== 14900) fail("149", steak.reason || String(steak.lineMinor));
const first = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `round-a-149-${stamp}` });
if (!first.sessionId || first.sessionClosed === true) fail("first payment", first.reason || "closed");
const replay = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `round-a-149-${stamp}` });
if (replay.sessionId !== first.sessionId || replay.idempotent !== true) fail("replay", replay.reason || replay.sessionId);

const joined = await call("/guest/self/join", { code: first.joinCode, name: "Guest B" });
if (joined.sessionId !== first.sessionId) fail("join", joined.reason || joined.sessionId);
const eggs = await call("/guest/self/line", {
  token: joined.token,
  itemId: "f7466eb3-4b56-491a-82df-6dfc9dc8e1f2",
  name: "Poached Eggs & Avocado Toast",
  quantity: 1,
  clientKey: "round-eggs",
});
if (eggs.lineMinor !== 6500) fail("65", eggs.reason || String(eggs.lineMinor));
const second = await call("/guest/self/confirm", { token: joined.token, idempotencyKey: `round-b-65-${stamp}` });
if (second.sessionId !== first.sessionId || second.additional !== true) fail("second payment", second.reason || "new session");

for (const [itemId, name, key] of [
  ["06835332-5625-478b-882b-160fba41d81b", "Avocado With Smoked Sea Salt", "waiter-avocado"],
  ["c4ac5047-0982-4b45-a29e-4da5fe9e82dd", "Frites", "waiter-frites"],
]) {
  const added = await call("/act", { action: "addItem", payload: [first.sessionId, { itemId, quantity: 1, clientKey: key }] }, waiter);
  if (added.ok === false) fail(name, added.reason);
}

const tea = await call("/guest/self/line", {
  token: welcome.token,
  itemId: "a438029a-4f95-40a5-9571-ec1f6c3bdfa9",
  name: "Jasmine Iced Tea",
  quantity: 1,
  clientKey: "round-tea",
});
if (tea.lineMinor !== 2500) fail("25", tea.reason || String(tea.lineMinor));
const third = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `round-a-25-${stamp}` });
if (third.sessionId !== first.sessionId || third.additional !== true) fail("third payment", third.reason || "not additional");

const before = await call("/state", null, cashier, "GET");
const session = (before.state.sessions || []).find((row) => row.id === first.sessionId);
if (!session || session.status !== "open") fail("session still open", session?.status || "missing");
const due = (before.state.bills || []).find((row) => row.sessionId === first.sessionId && !row.finalizedAt);
if (Number(due?.outstanding) !== 40) fail("outstanding 40", String(due?.outstanding));
const collected = await call("/act", {
  action: "recordSimulatedPayment",
  payload: [{}, { billId: due.id, sessionId: first.sessionId, tender: "card", amount: "40.00", idempotencyKey: `cashier-40-${stamp}` }],
}, cashier);
if (collected.ok === false) fail("cashier payment", collected.reason);
const finalized = await call("/act", { action: "finalizeBill", payload: { billId: due.id } }, cashier);
if (finalized.ok === false) fail("finalize", finalized.reason);
const after = await call("/state", null, cashier, "GET");
const rounds = (after.state.bills || []).filter((row) => row.sessionId === first.sessionId && row.grossMinor != null);
const bill = {
  grossMinor: rounds.reduce((sum, row) => sum + row.grossMinor, 0),
  vatMinor: rounds.reduce((sum, row) => sum + (row.vatMinor || 0), 0),
  taxableMinor: rounds.reduce((sum, row) => sum + (row.taxableMinor || 0), 0),
  outstanding: rounds.reduce((sum, row) => sum + Number(row.outstanding || 0), 0),
};
const payments = (after.state.payments || []).filter((row) => rounds.some((round) => round.id === row.billId));
const paid = payments.reduce((sum, row) => sum + row.amountMinor, 0);
const still = (after.state.sessions || []).find((row) => row.id === first.sessionId);
const table = (after.state.tables || []).find((row) => row.id === open.id);
if (bill.grossMinor !== 27900 || bill.vatMinor !== 3639 || bill.taxableMinor !== 24261) {
  fail("tax", `${bill.grossMinor}/${bill.vatMinor}/${bill.taxableMinor}`);
}
if (paid !== 27900 || payments.length !== 4 || Number(bill.outstanding) !== 0) {
  fail("payments", `${paid} ${payments.length} ${bill.outstanding}`);
}
if (still.status !== "open" || table.status === "open") fail("table remains seated", `${still.status}/${table.status}`);
const more = await call("/act", { action: "addItem", payload: [first.sessionId, { itemId: "cd773179-5772-4539-97bd-c4790a0f5908", quantity: 1, clientKey: "after-settle-olives" }] }, waiter);
if (more.ok === false) fail("order after settlement", more.reason);

console.log(JSON.stringify({
  ok: true,
  sessionId: first.sessionId,
  table: open.label,
  grossMinor: bill.grossMinor,
  vatMinor: bill.vatMinor,
  taxableMinor: bill.taxableMinor,
  payments: payments.length,
  outstanding: bill.outstanding,
  sessionStatus: still.status,
}, null, 2));

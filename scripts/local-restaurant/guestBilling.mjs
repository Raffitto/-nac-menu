/**
 * Dinner is finalized, then later rounds are billed without reopening it.
 * Catalogue lines: dinner 350, desserts 120, drinks 65, waiter 80.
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

const dinner = [
  ["885a84ea-59e4-419c-8e59-527e83f771cf", "Black Angus Steak Au Poivre"],
  ["e94304ba-0d3d-4ef9-993a-2b0bcef5914b", "Corn & White Truffle Risotto"],
  ["50704746-8170-4b6d-a0a8-49a5d3c5241d", "Cajun Chicken"],
  ["003af211-6c4d-49a3-b307-3068af5a3448", "Halloumi Fries"],
  ["2fa6a037-5b2e-4841-a2c4-e5df28a40136", "Small Sparkling Water"],
];
const desserts = [
  ["14e9a0db-477a-401f-933b-628d32dc2998", "Churros, Burnt Milk"],
  ["b4f85741-7a5c-44eb-8296-39833029f6aa", "Speculoos French Toast"],
  ["16ab504a-ee4b-416a-af91-79b6a417a80b", "Mushrooms"],
];
const drinks = [
  ["01d98fc0-c58f-48b8-9add-e40106346a27", "Latte"],
  ["5e234291-72cc-4cdd-8c94-f159911f1462", "Flat White"],
  ["2fa6a037-5b2e-4841-a2c4-e5df28a40136", "Small Sparkling Water"],
];
const waiterRound = [
  ["672b822f-d53b-45ac-a9cd-02c54e7f05c2", "Halloumi Fries"],
  ["c4ac5047-0982-4b45-a29e-4da5fe9e82dd", "Frites"],
  ["cd773179-5772-4539-97bd-c4790a0f5908", "Olives"],
];

const host = (await call("/demo-session", { email: "host.khobar@nac.test", role: "host" })).token;
const waiter = (await call("/demo-session", { email: "waiter.khobar@nac.test", role: "waiter" })).token;
const cashier = (await call("/demo-session", { email: "cashier.khobar@nac.test", role: "cashier" })).token;
const manager = (await call("/demo-session", { email: "manager.khobar@nac.test", role: "manager" })).token;
const state = await call("/state", null, host, "GET");
const open = (state.state?.tables || []).find((table) => table.status === "open" && table.active !== false);
if (!open) fail("open table", "none");
const codes = await call("/connected/qr", { action: "list" }, manager);
const code = codes.codes.find((row) => row.tableId === open.id)?.url?.split("nac-table=")[1];
const stamp = Date.now();
const welcome = await call("/guest/self/welcome", { code, name: "Round Guest", partySize: 2 });
if (!welcome.token) fail("welcome", welcome.reason);

async function guestLines(rows, prefix) {
  for (const [itemId, name] of rows) {
    const saved = await call("/guest/self/line", {
      token: welcome.token, itemId, name, quantity: 1, clientKey: `${prefix}-${stamp}-${itemId}`,
    });
    if (saved.ok === false) fail(name, saved.reason);
  }
}

async function payRound(key) {
  const paid = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `${key}-${stamp}` });
  if (!paid.sessionId) fail(key, paid.reason || "no session");
  const again = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `${key}-${stamp}` });
  if (again.sessionId !== paid.sessionId) fail(`${key} replay`, again.reason || again.sessionId);
  return paid;
}

await guestLines(dinner, "dinner");
const first = await payRound("dinner");
const sealed = await call("/act", { action: "finalizeBill", payload: { billId: `bill:${first.sessionId}` } }, cashier);
if (sealed.ok === false) fail("dinner finalize", sealed.reason);
await guestLines(desserts, "dessert");
await payRound("dessert");
await guestLines(drinks, "drink");
await payRound("drink");
for (const [itemId, name] of waiterRound) {
  const added = await call("/act", {
    action: "addItem",
    payload: [first.sessionId, { itemId, quantity: 1, clientKey: `waiter-${stamp}-${itemId}` }],
  }, waiter);
  if (added.ok === false) fail(name, added.reason);
}
const opened = await call("/act", { action: "openRound", payload: first.sessionId }, cashier);
if (!opened.billId) fail("open waiter round", opened.reason || "no bill");
const beforeLeave = await call("/state", null, cashier, "GET");
const openRound = (beforeLeave.state.bills || []).find((row) => row.sessionId === first.sessionId && !row.finalizedAt);
if (Number(openRound?.outstanding) !== 80) fail("outstanding 80", String(openRound?.outstanding));
const stillOpen = (beforeLeave.state.sessions || []).find((row) => row.id === first.sessionId);
if (stillOpen?.status !== "open") fail("open before departure", stillOpen?.status || "missing");
const collected = await call("/act", {
  action: "recordSimulatedPayment",
  payload: { billId: openRound.id, sessionId: first.sessionId, tender: "cash", amount: "80.00", idempotencyKey: `cashier-80-${stamp}` },
}, cashier);
if (collected.ok === false) fail("cashier 80", collected.reason);
const after = await call("/state", null, cashier, "GET");
const rounds = (after.state.bills || []).filter((row) => row.sessionId === first.sessionId && row.grossMinor != null);
const gross = rounds.reduce((sum, row) => sum + row.grossMinor, 0);
const vat = rounds.reduce((sum, row) => sum + (row.vatMinor || 0), 0);
const taxable = rounds.reduce((sum, row) => sum + (row.taxableMinor || 0), 0);
const payments = (after.state.payments || []).filter((row) => rounds.some((round) => round.id === row.billId));
const paid = payments.reduce((sum, row) => sum + row.amountMinor, 0);
const rounding = (after.state.adjustments || []).filter((row) => row.sessionId === first.sessionId && row.kind === "rounding");
const roundingMinor = rounding.reduce((sum, row) => sum + Math.round(Number(row.amount || 0) * 100), 0);
if (gross !== 61500 || paid !== 61500 || payments.length !== 4 || rounds.length !== 4) {
  fail("totals", `${gross} ${paid} payments=${payments.length} rounds=${rounds.length}`);
}
if (vat + roundingMinor !== 8022 || taxable - roundingMinor !== 53478) {
  fail("vat", `snapshot ${vat} rounding ${roundingMinor} taxable ${taxable}`);
}
const closed = await call("/act", { action: "closeTable", payload: first.sessionId }, cashier);
if (closed.ok === false) fail("leave", closed.reason);
const left = await call("/state", null, host, "GET");
const session = (left.state.sessions || []).find((row) => row.id === first.sessionId);
if (session?.status === "open") fail("departure status", session.status);

console.log(JSON.stringify({
  ok: true,
  sessionId: first.sessionId,
  table: open.label,
  grossMinor: gross,
  collectedMinor: paid,
  vatMinor: vat,
  roundingMinor,
  taxableMinor: taxable,
  rounds: rounds.map((row) => ({ gross: row.grossMinor, vat: row.vatMinor, taxable: row.taxableMinor })),
  payments: payments.length,
  sessionStatus: session?.status,
}, null, 2));

/**
 * Simultaneous confirms, a failed payment, and a repeated callback.
 * Local demo only. No live payment is captured.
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
  const json = await response.json().catch(() => ({ ok: false, reason: "unreadable" }));
  json.status = response.status;
  return json;
}

function fail(name, detail) {
  throw new Error(`${name}: ${detail}`);
}

const host = (await call("/demo-session", { email: "host.khobar@nac.test", role: "host" })).token;
const cashier = (await call("/demo-session", { email: "cashier.khobar@nac.test", role: "cashier" })).token;
const manager = (await call("/demo-session", { email: "manager.khobar@nac.test", role: "manager" })).token;
const state = await call("/state", null, host, "GET");
const open = (state.state?.tables || []).filter((table) => table.status === "open" && table.active !== false);
if (open.length < 1) fail("open table", String(open.length));
const codes = await call("/connected/qr", { action: "list" }, manager);
const stamp = Date.now();
const table = open[0];
const code = codes.codes.find((row) => row.tableId === table.id)?.url?.split("nac-table=")[1];
if (!code) fail("code", table.label);

const [left, right] = await Promise.all([
  call("/guest/self/welcome", { code, name: "Left", partySize: 2 }),
  call("/guest/self/welcome", { code, name: "Right", partySize: 2 }),
]);
if (!left.token || !right.token) fail("simultaneous welcome", `${left.reason || "ok"} ${right.reason || "ok"}`);
await call("/guest/self/line", { token: left.token, itemId: "cd773179-5772-4539-97bd-c4790a0f5908", name: "Olives", quantity: 1, clientKey: `edge-left-${stamp}` });
await call("/guest/self/line", { token: right.token, itemId: "cd773179-5772-4539-97bd-c4790a0f5908", name: "Olives", quantity: 1, clientKey: `edge-right-${stamp}` });
const raced = await Promise.all([
  call("/guest/self/confirm", { token: left.token, idempotencyKey: `edge-left-pay-${stamp}` }),
  call("/guest/self/confirm", { token: right.token, idempotencyKey: `edge-right-pay-${stamp}` }),
]);
const seated = raced.filter((row) => row.sessionId);
const refused = raced.filter((row) => row.ok === false);
if (seated.length !== 1 || new Set(seated.map((row) => row.sessionId)).size !== 1) {
  fail("one winner", JSON.stringify(raced.map((row) => row.sessionId || row.reason)));
}
if (!refused.length) fail("loser refused", "both confirmed");

const repeat = await call("/guest/self/confirm", { token: seated[0] === raced[0] ? left.token : right.token, idempotencyKey: `edge-repeat-${stamp}` });
if (repeat.sessionId !== seated[0].sessionId || repeat.idempotent !== true) fail("repeated callback", repeat.reason || repeat.sessionId);

const after = await call("/state", null, cashier, "GET");
const payments = (after.state.payments || []).filter((row) => row.billId === `bill:${seated[0].sessionId}`);
if (payments.length !== 1) fail("one payment", String(payments.length));
const tooMuch = await call("/act", {
  action: "recordSimulatedPayment",
  payload: { billId: `bill:${seated[0].sessionId}`, sessionId: seated[0].sessionId, tender: "card", amount: "500.00", idempotencyKey: `edge-too-much-${stamp}` },
}, cashier);
if (tooMuch.ok !== false && tooMuch.status < 400) fail("overpayment accepted", JSON.stringify(tooMuch));
const still = await call("/state", null, cashier, "GET");
const same = (still.state.payments || []).filter((row) => row.billId === `bill:${seated[0].sessionId}`);
if (same.length !== 1 || same[0].amountMinor !== payments[0].amountMinor) fail("history changed", String(same.length));

console.log(JSON.stringify({
  ok: true,
  sessionId: seated[0].sessionId,
  refused: refused[0].reason,
  payments: same.length,
}, null, 2));

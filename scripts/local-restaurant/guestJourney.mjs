/**
 * Local NAC OS 4.0 guest journey. Synthetic Khobar data only.
 * The public owner switches stay off. This uses the demo self-seat routes.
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

async function sign(email, role) {
  const result = await call("/demo-session", { email, role });
  if (!result.token) throw new Error(`sign-in failed for ${role}: ${result.reason}`);
  return result.token;
}

const report = [];
function step(name, ok, detail) {
  report.push({ name, ok, detail });
  if (!ok) throw new Error(`${name}: ${detail}`);
}

const manager = await sign("manager.khobar@nac.test", "manager");
const host = await sign("host.khobar@nac.test", "host");
const waiter = await sign("waiter.khobar@nac.test", "waiter");
const closed = await call("/guest/ordering-status", {});
step("public ordering switch stays off", closed.guestOrdering === false && closed.guestPayments === false, JSON.stringify(closed));

const codes = await call("/connected/qr", { action: "list" }, manager);
step("manager can list table codes", codes.ok === true && codes.codes?.length > 0, codes.reason || String(codes.codes?.length));
const denied = await call("/connected/qr", { action: "list" }, waiter);
step("waiter cannot manage QR codes", denied.ok === false, denied.reason);

const state = await call("/state", null, host, "GET");
const open = (state.state?.tables || []).filter((table) => table.status === "open" && table.active !== false);
step("open tables remain", open.length >= 3, String(open.length));
const [first, second, third] = open;
const codeFor = (table) => codes.codes.find((row) => row.tableId === table.id);
const occupied = (state.state?.tables || []).find((table) => table.status === "occupied" || table.status === "combined");

const entry = await call("/guest/self/table", { code: codeFor(first).url.split("nac-table=")[1] });
step("table code resolves without occupying it", entry.ok === true && entry.availability === "available" && entry.physicalPresenceVerified === false, entry.availability || entry.reason);

const welcome = await call("/guest/self/welcome", {
  code: codeFor(first).url.split("nac-table=")[1],
  name: "Guest 54",
  phone: "0500000000",
  partySize: 2,
  language: "en",
  marketingConsent: false,
});
step("guest identified without a profile lookup", Boolean(welcome.token) && welcome.profileDisclosed === false, welcome.reason || "token");

const names = [
  ["cd773179-5772-4539-97bd-c4790a0f5908", "Olives"],
  ["645257f0-d51e-45ea-bdb4-5fc21e77a6d1", "Cortado"],
  ["c3a0f220-da20-471a-bab3-2474c72e3ae0", "Brownie"],
];
for (const [itemId, name] of names) {
  const line = await call("/guest/self/line", { token: welcome.token, itemId, name, quantity: 1, clientKey: `guest-${name}` });
  step(`basket ${name}`, line.ok === true, line.reason || String(line.lineMinor));
}
const steak = await call("/guest/self/line", {
  token: welcome.token,
  itemId: "885a84ea-59e4-419c-8e59-527e83f771cf",
  name: "Black Angus Steak Au Poivre",
  modifierNames: ["House Salad"],
  quantity: 1,
  clientKey: "guest-steak",
});
step("steak with house salad is priced by the server", steak.ok === true && steak.lineMinor === 14900, steak.reason || String(steak.lineMinor));
const mismatch = await call("/guest/self/line", { token: welcome.token, name: "Olives", quantity: 1, price: 1, clientKey: "cheap-olives" });
step("client price is rejected", mismatch.reason === "price_mismatch", mismatch.reason || "accepted");

const confirmKey = `guest-journey-${Date.now()}`;
const confirmed = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: confirmKey });
step("simulated payment confirms one session", Boolean(confirmed.sessionId) && confirmed.paymentCaptured === false, confirmed.reason || confirmed.sessionId);
const replay = await call("/guest/self/confirm", { token: welcome.token, idempotencyKey: confirmKey });
step("repeated confirmation does not create another session", replay.sessionId === confirmed.sessionId && replay.idempotent === true, replay.sessionId || replay.reason);

const hostBox = await call("/connected/inbox", {}, host);
const waiterBox = await call("/connected/inbox", {}, waiter);
step("reception and waiter were notified", (hostBox.notifications || []).some((row) => row.session_id === confirmed.sessionId) && (waiterBox.notifications || []).some((row) => row.session_id === confirmed.sessionId), "missing notice");

const track = await call("/guest/self/track", { token: welcome.token });
step("guest can see preparation status", track.sessionId === confirmed.sessionId && (track.items || []).length >= 3, String((track.items || []).length));

const assist = await call("/guest/self/assist", { token: welcome.token, kind: "water" });
const again = await call("/guest/self/assist", { token: welcome.token, kind: "water" });
step("assistance is accepted once", assist.ok === true && again.duplicate === true, assist.reason || again.reason);

if (occupied) {
  const blocked = await call("/guest/self/welcome", {
    code: codeFor(occupied).url.split("nac-table=")[1],
    name: "Late Guest",
    partySize: 2,
  });
  step("occupied table cannot be claimed", blocked.ok === false, blocked.reason || "allowed");
}

const other = await call("/guest/self/welcome", {
  code: codeFor(second).url.split("nac-table=")[1],
  name: "Other Party",
  partySize: 2,
});
await call("/guest/self/line", { token: other.token, name: "Olives", quantity: 1, clientKey: "other-olives" });
const raced = await Promise.all([
  call("/guest/self/confirm", { token: welcome.token, idempotencyKey: `${confirmKey}-again` }),
  call("/guest/self/confirm", { token: other.token, idempotencyKey: `${confirmKey}-other` }),
]);
const winners = raced.filter((row) => row.sessionId && row.sessionId !== confirmed.sessionId);
step("a second party can confirm a different open table", winners.length === 1, raced.map((row) => row.reason || row.sessionId).join(" | "));

const left = await call("/guest/self/welcome", { code: codeFor(third).url.split("nac-table=")[1], name: "Hold Guest", partySize: 2 });
await call("/guest/self/line", { token: left.token, name: "Olives", quantity: 1, clientKey: "hold-olives" });
const holdKey = `${confirmKey}-hold`;
const interrupted = await call("/guest/self/confirm", { token: left.token, idempotencyKey: holdKey, simulate: "interrupt" });
step("interrupted confirmation is recoverable", interrupted.recoverable === true && !interrupted.sessionId, interrupted.reason || "session created");
const recovered = await call("/guest/self/confirm", { token: left.token, idempotencyKey: holdKey });
step("recovery creates one session", Boolean(recovered.sessionId), recovered.reason || recovered.sessionId);

const revoked = await call("/connected/qr", { action: "revoke", tableId: third.id }, manager);
const afterRevoke = await call("/guest/self/table", { code: codeFor(third).url.split("nac-table=")[1] });
step("revoked code stops new entry", revoked.ok === true && afterRevoke.reason === "qr_revoked", afterRevoke.reason || "still active");
const invalid = await call("/guest/self/table", { code: "not-a-real-code" });
step("unknown code is rejected", invalid.reason === "qr_invalid", invalid.reason || "accepted");
const staffAttempt = await call("/connected/inbox", {}, welcome.token);
step("guest token cannot open the staff inbox", staffAttempt.status === 401 || staffAttempt.reason === "sign_in_required", staffAttempt.reason || String(staffAttempt.status));

console.log(JSON.stringify({ ok: true, sessionId: confirmed.sessionId, table: first.label, steps: report.length }, null, 2));

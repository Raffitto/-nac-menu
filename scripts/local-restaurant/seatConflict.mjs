/**
 * Local-only race: two hosts seat different parties on one table,
 * then two open sessions try to join the same extra table.
 * Leaves the winning local demo parties in place. Does not reset the database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
for (const line of readFileSync(path.join(root, "scripts/local-restaurant/.env"), "utf8").split("\n")) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const api = `http://127.0.0.1:${process.env.LOCAL_API_PORT || 4197}`;
const password = process.env.LOCAL_DEV_PASSWORD || "local-dev";
const stamp = String(Date.now()).slice(-6);

async function call(pathname, token, body) {
  const response = await fetch(api + pathname, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  return { status: response.status, ...payload };
}

async function arrive(token, name, phone) {
  const reserved = await call("/act", token, {
    action: "reserve",
    payload: { guestName: name, phone, partySize: 2, date: "2026-11-17", time: "19:45" },
  });
  if (!reserved.ok) throw new Error(`reserve ${name}: ${reserved.reason}`);
  const arrived = await call("/act", token, { action: "markArrived", payload: reserved.reservation.id });
  if (!arrived.ok) throw new Error(`arrive ${name}: ${arrived.reason}`);
  return reserved.reservation.id;
}

async function main() {
  const host = await call("/login", null, { email: "host.khobar@nac.test", password, role: "host" });
  if (!host.ok) throw new Error(`login ${host.reason}`);
  const state = await call("/state", host.token);
  const byLabel = new Map((state.state.tables || []).map((table) => [table.label, table]));
  for (const label of ["12", "16", "17", "18"]) {
    const table = byLabel.get(label);
    if (!table || table.status !== "open") throw new Error(`table ${label} is ${table?.status || "missing"}`);
  }
  const contested = byLabel.get("16");
  const leftId = await arrive(host.token, `Race ${stamp} A`, `0551${stamp}`);
  const rightId = await arrive(host.token, `Race ${stamp} B`, `0552${stamp}`);
  const [left, right] = await Promise.all([
    call("/act", host.token, { action: "seatParty", payload: [leftId, contested.id, []] }),
    call("/act", host.token, { action: "seatParty", payload: [rightId, contested.id, []] }),
  ]);
  const outcomes = [left, right].map((row) => (row.ok ? "seated" : row.reason));
  const after = await call("/state", host.token);
  const openOnTable = (after.state.sessions || []).filter((row) => row.tableId === contested.id && row.status === "open");
  const primaryOk = outcomes.filter((row) => row === "seated").length === 1
    && outcomes.filter((row) => row === "table_unavailable").length === 1
    && openOnTable.length === 1;
  const loserId = left.ok ? rightId : leftId;
  const parked = await call("/act", host.token, { action: "seatParty", payload: [loserId, byLabel.get("17").id, []] });
  const thirdId = await arrive(host.token, `Race ${stamp} C`, `0553${stamp}`);
  const third = await call("/act", host.token, { action: "seatParty", payload: [thirdId, byLabel.get("18").id, []] });
  const spare = byLabel.get("12");
  const [joinedA, joinedB] = await Promise.all([
    call("/act", host.token, { action: "combineTables", payload: [parked.sessionId, [spare.id]] }),
    call("/act", host.token, { action: "combineTables", payload: [third.sessionId, [spare.id]] }),
  ]);
  const joinOutcomes = [joinedA, joinedB].map((row) => (row.ok ? "joined" : row.reason));
  const joinOk = joinOutcomes.filter((row) => row === "joined").length === 1
    && joinOutcomes.filter((row) => row === "table_unavailable").length === 1;
  const report = {
    primary: { table: "16", outcomes, sessionId: openOnTable[0]?.id || null, ok: primaryOk },
    join: {
      table: "12",
      sessions: [parked.sessionId, third.sessionId],
      outcomes: joinOutcomes,
      ok: joinOk && parked.ok === true && third.ok === true,
    },
  };
  console.log(JSON.stringify(report));
  if (!report.primary.ok || !report.join.ok) process.exit(1);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

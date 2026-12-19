import fs from "fs";
import path from "path";
import pg from "pg";
import { FINANCIAL_SOURCES, classifyFinancialEvent, dedupeFinancialEvents, serviceDay } from "./integrationContract";

test("simulated, operational, and Foodics amounts stay in separate sources", () => {
  const simulated = classifyFinancialEvent({ id: "pay-1", test_mode: true, amount_minor: 15900 });
  const operational = classifyFinancialEvent({ id: "pay-2", test_mode: false, amount_minor: 5000 });
  const foodics = classifyFinancialEvent({ id: "fx-1", source: "foodics", amountMinor: 8000 });
  const reversal = classifyFinancialEvent({ id: "rev-1", kind: "reversal", reverses_entry_id: "entry-1", amount_minor: 500 });
  expect(simulated).toMatchObject({ source: "restaurant_simulated", recognizedRevenue: false, foodics: false });
  expect(operational).toMatchObject({ source: "restaurant_operational", recognizedRevenue: false });
  expect(foodics).toMatchObject({ source: "foodics_historical", recognizedRevenue: false, testMode: false });
  expect(reversal).toMatchObject({ source: "reversal", recognizedRevenue: false, reversesId: "entry-1", originalPreserved: true });
  expect(simulated.amountMinor + operational.amountMinor).not.toBe(foodics.amountMinor);
  expect(serviceDay({})).toEqual({ status: "not_configured", date: null });
});

test("the same source event is kept once and a reversal stays separate", () => {
  const events = [
    { id: "pay-1", test_mode: true, amount_minor: 1000, kind: "payment" },
    { id: "pay-1", test_mode: true, amount_minor: 1000, kind: "payment" },
    { id: "rev-1", kind: "reversal", reverses_entry_id: "pay-1", amount_minor: 1000 },
  ];
  const kept = dedupeFinancialEvents(events);
  expect(kept).toHaveLength(2);
  expect(kept.map((row) => classifyFinancialEvent(row).source)).toEqual(["restaurant_simulated", "reversal"]);
});

test("the local tables still have the contracted columns", async () => {
  const env = readLocalEnv();
  if (!env) return;
  const admin = new pg.Client({
    host: "127.0.0.1",
    port: Number(env.LOCAL_DB_PORT),
    database: env.LOCAL_DB_NAME,
    user: "postgres",
    password: env.LOCAL_DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });
  await admin.connect();
  try {
    const contract = JSON.parse(fs.readFileSync(path.resolve("src/restaurant/unification/integrationContract.json"), "utf8"));
    expect(contract.sources.restaurant_simulated).toEqual(FINANCIAL_SOURCES.restaurant_simulated);
    expect(contract.workCommitAvailable).toBe(false);
    for (const entity of Object.values(contract.entities)) {
      const columns = await admin.query(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
        [entity.table],
      );
      const names = new Set(columns.rows.map((row) => row.column_name));
      for (const column of entity.required) {
        expect(names.has(column)).toBe(true);
      }
    }
  } finally {
    await admin.end();
  }
});

function readLocalEnv() {
  const env = {};
  if (!fs.existsSync(path.resolve("scripts/local-restaurant/.env"))) return;
  fs.readFileSync(path.resolve("scripts/local-restaurant/.env"), "utf8").split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  });
  return env;
}

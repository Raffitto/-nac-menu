import { readFileSync } from "node:fs";
import pg from "pg";
import { classifyCatalogue } from "../../src/restaurant/service/stationPolicy.js";

const baseline = JSON.parse(readFileSync(new URL("../../src/catalogue/guest-menu-baseline-khobar.json", import.meta.url)));
const decisions = classifyCatalogue(baseline);
const review = decisions.filter((row) => row.confidence !== "high");
if (review.length) {
  console.error(JSON.stringify({ review }, null, 2));
  throw new Error("refusing to apply while a placement is unclassified");
}

const client = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.LOCAL_DB_PORT),
  database: process.env.LOCAL_DB_NAME,
  user: "postgres",
  password: process.env.LOCAL_DB_PASSWORD,
});

await client.connect();
try {
  await client.query("begin");
  await client.query("select set_config('request.jwt.claim.email', 'manager.khobar@nac.test', true)");
  async function ensure(code, name) {
    const found = (await client.query(
      "select id from restaurant_stations where branch_id = 'khobar' and code = $1",
      [code],
    )).rows[0];
    if (found) {
      await client.query("select restaurant_update_station($1, $2, true)", [found.id, name]);
      return found.id;
    }
    return (await client.query(
      "select id from restaurant_create_station('khobar', $1, $2)",
      [code, name],
    )).rows[0].id;
  }
  const kitchen = await ensure("kitchen", "Kitchen");
  const bar = await ensure("bar", "Bar");
  const dessert = await ensure("dessert", "Dessert");
  const stationId = { kitchen, bar, dessert };
  for (const row of decisions) {
    await client.query("select restaurant_assign_item_station('khobar', $1, $2)", [row.id, stationId[row.station]]);
  }
  const grill = (await client.query(
    "select id from restaurant_stations where branch_id = 'khobar' and code = 'grill'",
  )).rows[0];
  if (grill) await client.query("select restaurant_update_station($1, 'Grill', false)", [grill.id]);
  const moved = await client.query(
    `update restaurant_order_items
     set station_id = $1, station_code = 'kitchen', station_name = 'Kitchen'
     where branch_id = 'khobar' and station_code = 'grill'
       and status in ('queued', 'accepted', 'preparing', 'ready')
     returning id`,
    [kitchen],
  );
  await client.query("commit");
  const counts = decisions.reduce((sum, row) => {
    sum[row.station] = (sum[row.station] || 0) + 1;
    return sum;
  }, {});
  console.log(JSON.stringify({ counts, movedOpenGrillItems: moved.rowCount, review: review.length }));
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}

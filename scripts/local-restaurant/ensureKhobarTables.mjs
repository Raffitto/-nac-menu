/**
 * Ensure every SevenRooms Khobar floor table exists in the local journey DB.
 * Capacities stay in the service snapshot (operational covers), not as surveyed DB columns.
 */
import { KHOBAR_TABLES, operationalCovers } from "../../src/restaurant/layouts/khobarFloor.js";

export { operationalCovers };

export function khobarTableRows() {
  return KHOBAR_TABLES.map((table) => ({
    id: `khobar:${table.label}`,
    branchId: "khobar",
    label: table.label,
    covers: operationalCovers(table),
    zone: table.zone,
    shape: table.shape,
  }));
}

export async function ensureKhobarTables(client) {
  const rows = khobarTableRows();
  for (const row of rows) {
    await client.query(
      `insert into restaurant_tables (id, branch_id, label, active)
       values ($1, $2, $3, true)
       on conflict (id) do update set active = true, removed_at = null`,
      [row.id, row.branchId, row.label],
    );
  }
  return rows.length;
}

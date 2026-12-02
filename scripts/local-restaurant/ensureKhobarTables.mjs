/**
 * Ensure every published Khobar floor table exists in the service database.
 * Verified PDF capacities are written only when the table has none yet.
 */
import { KHOBAR_TABLES, khobarOperationalByLabel, operationalCovers, verifiedCapacity } from "../../src/restaurant/layouts/khobarFloor.js";

export { operationalCovers };

export function khobarTableRows() {
  return KHOBAR_TABLES.map((table) => {
    const verified = verifiedCapacity(table.label);
    const ops = khobarOperationalByLabel().get(table.label);
    return {
      id: `khobar:${table.label}`,
      branchId: "khobar",
      label: table.label,
      covers: verified ? verified.max : ops?.covers,
      minParty: verified ? verified.min : null,
      verified: Boolean(verified),
      zone: table.zone,
      shape: table.shape,
    };
  });
}

export async function ensureKhobarTables(client) {
  const rows = khobarTableRows();
  const minColumn = (await client.query(
    `select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'restaurant_tables' and column_name = 'min_party_size'`,
  )).rowCount > 0;
  for (const row of rows) {
    if (minColumn && row.verified) {
      await client.query(
        `insert into restaurant_tables (id, branch_id, label, active, verified_seats, min_party_size)
         values ($1, $2, $3, true, $4, $5)
         on conflict (id) do update set
           active = true,
           removed_at = null,
           verified_seats = coalesce(restaurant_tables.verified_seats, excluded.verified_seats),
           min_party_size = coalesce(restaurant_tables.min_party_size, excluded.min_party_size)`,
        [row.id, row.branchId, row.label, row.covers, row.minParty],
      );
    } else if (row.verified) {
      await client.query(
        `insert into restaurant_tables (id, branch_id, label, active, verified_seats)
         values ($1, $2, $3, true, $4)
         on conflict (id) do update set
           active = true,
           removed_at = null,
           verified_seats = coalesce(restaurant_tables.verified_seats, excluded.verified_seats)`,
        [row.id, row.branchId, row.label, row.covers],
      );
    } else {
      await client.query(
        `insert into restaurant_tables (id, branch_id, label, active)
         values ($1, $2, $3, true)
         on conflict (id) do update set active = true, removed_at = null`,
        [row.id, row.branchId, row.label],
      );
    }
  }
  return rows.length;
}

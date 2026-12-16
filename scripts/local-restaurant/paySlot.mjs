/**
 * Pay confirmation shares one hosted database connection.
 * A duplicate must leave that connection before the floor snapshot.
 * The idle window stays above the slowest visible state poll so the
 * next confirmation does not pay for a new TLS handshake.
 */

export const HOSTED_POOL_IDLE_MS = 45000;

export const PAYMENT_RESULT_SQL = `
select p.id, (p.xmin::text = txid_current()::text) as inserted_here
from restaurant_record_simulated_payment($1, $2, $3, $4) as recorded
join restaurant_payments p on p.id = recorded.id
`;

export function revisionConflict(expectedRevision, currentRevision, action) {
  if (action === "pay") return false;
  if (expectedRevision == null || expectedRevision === "") return false;
  const expected = Number(expectedRevision);
  if (!Number.isInteger(expected)) return false;
  return expected !== Number(currentRevision);
}

export function sameKeyDecision(requested, stored) {
  const byKey = new Map((stored || []).map((row) => [String(row.idempotency_key), row]));
  if (!requested.length) return "proceed";
  for (const row of requested) {
    const found = byKey.get(String(row.key));
    if (!found) return "proceed";
    if (found.method !== row.method || Number(found.amount_minor) !== Number(row.amount)) return "conflict";
  }
  return "duplicate";
}

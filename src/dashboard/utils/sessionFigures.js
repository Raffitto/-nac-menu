/** Figures the session dashboard may show. An omitted metric stays null. */

export const QR_SESSIONS_ALL_TIME_LABEL = "QR Sessions (all time)";

export function qrSessionsAllTime(aggregates) {
  const funnel = aggregates?.funnel;
  if (funnel?.distinct_session_hashes !== true || funnel.qr_scans == null) return null;
  const count = Number(funnel.qr_scans);
  return Number.isFinite(count) ? count : null;
}

export function returningSessionPercent(aggregates) {
  if (aggregates?.returning_sessions == null) return null;
  const returning = Number(aggregates.returning_sessions);
  const qr = qrSessionsAllTime(aggregates);
  if (!Number.isFinite(returning) || qr == null || qr <= 0) return null;
  return Math.round((returning / qr) * 100);
}

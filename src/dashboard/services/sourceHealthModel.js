/**
 * Compact manager-facing source-health model.
 * Technical Drive/run evidence stays in the Data & Source Health drawer.
 */

import { DRIVE_SYNC_STATES } from "../../intelligence/askNac/vault/driveIngestionHealth";

export const SOURCE_HEALTH_STATES = Object.freeze({
  CONNECTING: DRIVE_SYNC_STATES.CONNECTING,
  CONNECTED: DRIVE_SYNC_STATES.CONNECTED,
  SYNCHRONIZING: DRIVE_SYNC_STATES.SYNCHRONIZING,
  UP_TO_DATE: DRIVE_SYNC_STATES.UP_TO_DATE,
  SYNC_FAILED: DRIVE_SYNC_STATES.SYNC_FAILED,
});

export function compactSourceHealth({ syncState, coverage } = {}) {
  const label = syncState?.label || SOURCE_HEALTH_STATES.CONNECTING;
  const summary = coverage?.summary;
  const attention = Boolean(
    summary && (summary.stale || summary.unreconciled || summary.unavailable || summary.partial),
  );
  return {
    state: syncState?.state || label,
    label,
    reason: syncState?.reason || null,
    attention,
    reconnectRequired: Boolean(syncState?.reconnectRequired),
    fresh: summary?.fresh ?? null,
    stale: summary?.stale ?? null,
    unreconciled: summary?.unreconciled ?? null,
    unavailable: summary?.unavailable ?? null,
    partial: summary?.partial ?? null,
  };
}

export function sourceHealthTone(label) {
  if (label === SOURCE_HEALTH_STATES.UP_TO_DATE) return "ok";
  if (label === SOURCE_HEALTH_STATES.CONNECTED) return "ok";
  if (label === SOURCE_HEALTH_STATES.SYNCHRONIZING || label === SOURCE_HEALTH_STATES.CONNECTING) return "pending";
  if (label === SOURCE_HEALTH_STATES.SYNC_FAILED) return "danger";
  return "muted";
}

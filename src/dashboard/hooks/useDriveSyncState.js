import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { fetchDriveSyncStatus } from "../../lib/askNacVaultApi";
import {
  deriveDriveSyncState,
  riyadhDateISO,
  addCalendarDays,
} from "../../intelligence/askNac/vault/driveIngestionHealth";
import { cachedDashboardQuery, peekDashboardQueryCache } from "../services/dashboardQueryCache";

function stateFromStatus(status) {
  return deriveDriveSyncState({
    connection: status?.connection || (status?.connected ? { status: "active", last_error: null } : null),
    latestRun: status?.latestRun || status?.latest_run || null,
    publication: status?.publication || null,
    expectedPublicationDate: addCalendarDays(riyadhDateISO(), -1),
  });
}

export function useDriveSyncState({ enabled = true } = {}) {
  const peeked = enabled ? peekDashboardQueryCache(["drive-sync"]) : undefined;
  const [syncState, setSyncState] = useState(() => (
    peeked ? stateFromStatus(peeked) : deriveDriveSyncState({ loading: true })
  ));
  const [raw, setRaw] = useState(peeked || null);

  const load = useCallback(async ({ bypass = false } = {}) => {
    if (!enabled) return;
    const warm = !bypass ? peekDashboardQueryCache(["drive-sync"]) : undefined;
    if (warm) {
      setRaw(warm);
      setSyncState(stateFromStatus(warm));
    } else {
      setSyncState(deriveDriveSyncState({ loading: true }));
    }
    try {
      const sessionRes = await supabase?.auth?.getSession?.();
      const session = sessionRes?.data?.session || null;
      if (!session) {
        setRaw(null);
        setSyncState(deriveDriveSyncState({ connection: null }));
        return;
      }
      const status = await cachedDashboardQuery(
        ["drive-sync"],
        () => fetchDriveSyncStatus(supabase, session),
        { bypass },
      );
      setRaw(status);
      setSyncState(stateFromStatus(status));
    } catch {
      setSyncState(deriveDriveSyncState({ connection: null }));
    }
  }, [enabled]);

  useEffect(() => {
    load();
    const onComplete = () => load({ bypass: true });
    window.addEventListener("nac:drive-oauth-complete", onComplete);
    return () => window.removeEventListener("nac:drive-oauth-complete", onComplete);
  }, [load]);

  return { syncState, raw, reload: load };
}

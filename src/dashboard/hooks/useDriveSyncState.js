import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { fetchDriveSyncStatus } from "../../lib/askNacVaultApi";
import {
  deriveDriveSyncState,
  riyadhDateISO,
  addCalendarDays,
} from "../../intelligence/askNac/vault/driveIngestionHealth";

export function useDriveSyncState({ enabled = true } = {}) {
  const [syncState, setSyncState] = useState(() => deriveDriveSyncState({ loading: true }));
  const [raw, setRaw] = useState(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    setSyncState(deriveDriveSyncState({ loading: true }));
    try {
      const sessionRes = await supabase?.auth?.getSession?.();
      const session = sessionRes?.data?.session || null;
      if (!session) {
        setRaw(null);
        setSyncState(deriveDriveSyncState({ connection: null }));
        return;
      }
      const status = await fetchDriveSyncStatus(supabase, session);
      setRaw(status);
      setSyncState(deriveDriveSyncState({
        connection: status?.connection || (status?.connected ? { status: "active", last_error: null } : null),
        latestRun: status?.latestRun || status?.latest_run || null,
        publication: status?.publication || null,
        expectedPublicationDate: addCalendarDays(riyadhDateISO(), -1),
      }));
    } catch {
      setSyncState(deriveDriveSyncState({ connection: null }));
    }
  }, [enabled]);

  useEffect(() => {
    load();
    const onComplete = () => load();
    window.addEventListener("nac:drive-oauth-complete", onComplete);
    return () => window.removeEventListener("nac:drive-oauth-complete", onComplete);
  }, [load]);

  return { syncState, raw, reload: load };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveCommercialSnapshot } from "../services/liveCommercialDataService";

export function useLiveCommercialData({ branchId = "khobar", days = 30, enabled = true } = {}) {
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled) return;
      const reqId = ++reqIdRef.current;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const result = await fetchLiveCommercialSnapshot({ branchId, days });
        if (reqId !== reqIdRef.current) return;
        setSnapshot(result);
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setError(err?.message || "Unable to load live commercial snapshot.");
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [branchId, days, enabled],
  );

  useEffect(() => {
    load({ silent: false });
  }, [load]);

  const reload = useCallback(() => load({ silent: true }), [load]);

  return {
    snapshot,
    loading,
    refreshing,
    error,
    reload,
  };
}

export default useLiveCommercialData;

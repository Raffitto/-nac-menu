import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveCommercialSnapshot } from "../services/liveCommercialDataService";
import {
  cachedDashboardQuery,
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "../services/dashboardQueryCache";

export function useLiveCommercialData({ branchId = "khobar", days = 30, enabled = true } = {}) {
  const cacheKey = ["commercial", branchId, days];
  const peeked = enabled ? peekDashboardQueryCache(cacheKey) : undefined;
  const [snapshot, setSnapshot] = useState(peeked || null);
  const [loading, setLoading] = useState(Boolean(enabled) && peeked === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled) return;
      const reqId = ++reqIdRef.current;
      const warm = !silent ? peekDashboardQueryCache(["commercial", branchId, days]) : undefined;
      if (warm !== undefined) {
        setSnapshot(warm);
        setLoading(false);
      } else if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const result = await cachedDashboardQuery(
          ["commercial", branchId, days],
          () => fetchLiveCommercialSnapshot({ branchId, days }),
          { bypass: silent },
        );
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

  const reload = useCallback(() => {
    invalidateDashboardQueryCache("commercial|" + branchId);
    return load({ silent: true });
  }, [load, branchId]);

  return {
    snapshot,
    loading,
    refreshing,
    error,
    reload,
  };
}

export default useLiveCommercialData;

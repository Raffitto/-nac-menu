import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveCommercialSnapshot } from "../services/liveCommercialDataService";
import {
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "../services/dashboardQueryCache";

const COMMERCIAL_LOAD_DEADLINE_MS = 12000;

function withDeadline(promise, ms, fallback) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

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
      if (!enabled) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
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
        // fetchLiveCommercialSnapshot owns the commercial cache key.
        // Wrapping it again with the same key deadlocks the in-flight entry.
        const result = await withDeadline(
          fetchLiveCommercialSnapshot({ branchId, days, bypassCache: silent }),
          COMMERCIAL_LOAD_DEADLINE_MS,
          { __timedOut: true },
        );
        if (reqId !== reqIdRef.current) return;
        if (result?.__timedOut) {
          setError("Completed-order performance did not arrive. Retry.");
        } else {
          setSnapshot(result || null);
        }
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
    invalidateDashboardQueryCache("rpc|");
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

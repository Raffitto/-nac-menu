import { useCallback, useEffect, useRef, useState } from "react";
import { fetchOperationalCoverage } from "../services/operationalCoverageService";
import { invalidateDashboardQueryCache, peekDashboardQueryCache } from "../services/dashboardQueryCache";

export function useOperationalCoverage({ branchId = "khobar", enabled = true } = {}) {
  const peeked = enabled ? peekDashboardQueryCache(["coverage", branchId, ""]) : undefined;
  const [coverage, setCoverage] = useState(peeked || null);
  const [loading, setLoading] = useState(Boolean(enabled) && peeked === undefined);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async ({ bypass = false } = {}) => {
    if (!enabled) return;
    const reqId = ++reqIdRef.current;
    const warm = !bypass ? peekDashboardQueryCache(["coverage", branchId, ""]) : undefined;
    if (warm !== undefined) {
      setCoverage(warm);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await fetchOperationalCoverage({ branchId, bypassCache: bypass });
      if (reqId !== reqIdRef.current) return;
      setCoverage(result);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.message || "Unable to load source coverage.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [branchId, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  const reload = useCallback(() => {
    invalidateDashboardQueryCache("coverage|" + branchId);
    return load({ bypass: true });
  }, [load, branchId]);

  return { coverage, loading, error, reload };
}

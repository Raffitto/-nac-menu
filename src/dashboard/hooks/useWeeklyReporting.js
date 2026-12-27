import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding } from "../services/weeklyReportingService";
import {
  cachedDashboardQuery,
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "../services/dashboardQueryCache";

export function useWeeklyReporting({
  branchId = "khobar",
  weekEnding,
  profile,
  enabled = true,
} = {}) {
  const resolvedWeek = weekEnding || latestCompletedWeekEnding();
  const peeked = enabled ? peekDashboardQueryCache(["weekly", branchId, resolvedWeek]) : undefined;
  const peekedSnapshot = peeked?.snapshot && !peeked?.suppressed ? peeked.snapshot : null;
  const [snapshot, setSnapshot] = useState(peekedSnapshot);
  const [loading, setLoading] = useState(Boolean(enabled) && peeked === undefined);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const load = useCallback(async ({ bypass = false } = {}) => {
    if (!enabled) return;
    const reqId = ++reqIdRef.current;
    const requestedBranch = branchId;
    const requestedWeek = resolvedWeek;
    const warm = !bypass ? peekDashboardQueryCache(["weekly", requestedBranch, requestedWeek]) : undefined;
    if (warm?.snapshot && !warm.suppressed) {
      setSnapshot(warm.snapshot);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await cachedDashboardQuery(
        ["weekly", requestedBranch, requestedWeek],
        () => fetchWeeklyReportingSnapshot({
          branchId: requestedBranch,
          weekEnding: requestedWeek,
          getProfile: () => profileRef.current,
        }),
        { bypass },
      );
      if (reqId !== reqIdRef.current) return;
      if (result.suppressed) {
        setSnapshot(null);
        setError(result.reason || "Access revoked or branch/date changed.");
        return;
      }
      if (
        result.snapshot &&
        (result.snapshot.branchId !== requestedBranch || result.snapshot.weekEnding !== requestedWeek)
      ) {
        return;
      }
      setSnapshot(result.snapshot);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.message || "Unable to refresh weekly snapshot.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [branchId, resolvedWeek, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  const reload = useCallback(() => {
    invalidateDashboardQueryCache("weekly|" + branchId);
    return load({ bypass: true });
  }, [load, branchId]);

  return { snapshot, loading, error, reload, weekEnding: resolvedWeek };
}

export default useWeeklyReporting;

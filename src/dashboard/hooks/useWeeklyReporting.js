import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding, assertReportAccess } from "../services/weeklyReportingService";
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
  progressive = false,
} = {}) {
  const resolvedWeek = weekEnding || latestCompletedWeekEnding();
  const authorized = enabled && assertReportAccess({ profile, branchId }).ok;
  const peeked = authorized ? peekDashboardQueryCache(["weekly", branchId, resolvedWeek]) : undefined;
  const peekedSnapshot = peeked?.snapshot && !peeked?.suppressed ? peeked.snapshot : null;
  const [snapshot, setSnapshot] = useState(peekedSnapshot);
  const [loading, setLoading] = useState(Boolean(enabled) && peeked === undefined);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const load = useCallback(async ({ bypass = false } = {}) => {
    if (!authorized) { ++reqIdRef.current; setSnapshot(null); setLoading(false); return; }
    const reqId = ++reqIdRef.current;
    const requestedBranch = branchId;
    const requestedWeek = resolvedWeek;
    const warm = !bypass ? peekDashboardQueryCache(["weekly", requestedBranch, requestedWeek]) : undefined;
    if (warm?.snapshot && !warm.suppressed) {
      setSnapshot(warm.snapshot);
      setLoading(false);
    } else {
      setSnapshot((old) => old?.branchId === requestedBranch && old?.weekEnding === requestedWeek ? old : null);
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
          onPartialSnapshot: progressive ? (partial) => {
            if (reqId !== reqIdRef.current || partial?.branchId !== requestedBranch || partial?.weekEnding !== requestedWeek ||
              !assertReportAccess({profile:profileRef.current,branchId:requestedBranch}).ok) return;
            setSnapshot((prior) => prior?.branchId === requestedBranch && prior?.weekEnding === requestedWeek && !prior.pendingSources ? prior : partial);
          } : undefined,
        }),
        { bypass, shouldCache: (value) => !value?.suppressed && !value?.sourceErrors?.length },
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
      if (result.sourceErrors?.includes("commerce_orders")) {
        setError("Selected week could not be refreshed. Verified cached week or other available sources are shown; retry.");
        setSnapshot((prior) => prior?.branchId === requestedBranch && prior?.weekEnding === requestedWeek && !prior.pendingSources && prior.commercial?.week?.coverage?.complete
          ? prior : result.snapshot);
        return;
      }
      if (result.sourceErrors?.length) setError("Some sources failed to load. Verified weekly data is shown; retry for missing sources.");
      setSnapshot(result.snapshot);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.message || "Unable to refresh weekly snapshot.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [branchId, resolvedWeek, authorized, progressive]);

  useEffect(() => {
    load();
    return () => { reqIdRef.current++; };
  }, [load]);

  const reload = useCallback(() => {
    invalidateDashboardQueryCache("weekly|" + branchId);
    return load({ bypass: true });
  }, [load, branchId]);

  return { snapshot: authorized && snapshot?.branchId === branchId && snapshot?.weekEnding === resolvedWeek ? snapshot : null, loading, error, reload, weekEnding: resolvedWeek };
}

export default useWeeklyReporting;

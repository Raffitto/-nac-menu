import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWeeklyReportingSnapshot, latestCompletedWeekEnding } from "../services/weeklyReportingService";

export function useWeeklyReporting({
  branchId = "khobar",
  weekEnding,
  profile,
  enabled = true,
} = {}) {
  const resolvedWeek = weekEnding || latestCompletedWeekEnding();
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const load = useCallback(async () => {
    if (!enabled) return;
    const reqId = ++reqIdRef.current;
    const requestedBranch = branchId;
    const requestedWeek = resolvedWeek;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchWeeklyReportingSnapshot({
        branchId: requestedBranch,
        weekEnding: requestedWeek,
        getProfile: () => profileRef.current,
      });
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

  return { snapshot, loading, error, reload: load, weekEnding: resolvedWeek };
}

export default useWeeklyReporting;

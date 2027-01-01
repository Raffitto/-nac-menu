import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveCommercialSnapshot } from "../services/liveCommercialDataService";
import {
  invalidateDashboardQueryCache,
  peekDashboardQueryCache,
} from "../services/dashboardQueryCache";

const COMMERCIAL_LOAD_DEADLINE_MS = 16000;

function sameCommercialScope(snapshot, branchId, days, endDate) {
  return Boolean(
    snapshot
    && snapshot.branchId === branchId
    && snapshot.windowDays === days
    && (snapshot.requestedEndDate || null) === endDate,
  );
}

function hasVerifiedSales(snapshot) {
  return snapshot?.orders?.status !== "unavailable" && snapshot?.orders?.netSales != null;
}

function unavailableSalesSnapshot({ branchId, days, endDate, errors }) {
  return {
    branchId,
    windowDays: days,
    requestedEndDate: endDate,
    fetchedAt: null,
    orders: {
      status: "unavailable",
      netSales: null,
      grossSales: null,
      vatAmount: null,
      covers: null,
      orderCount: null,
      avgCheck: null,
      avgTicket: null,
      latestDate: null,
      earliestDate: null,
      dailySeries: [],
    },
    errors: errors || ["commerce_orders: unavailable"],
  };
}

function withDeadline(promise, ms, fallback) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function useLiveCommercialData({ branchId = "khobar", days = 30, endDate = null, enabled = true, progressive = false } = {}) {
  const cacheKey = ["commercial", branchId, days, ...(endDate ? [endDate] : [])];
  const peeked = enabled ? peekDashboardQueryCache(cacheKey) : undefined;
  const [snapshot, setSnapshot] = useState(peeked || null);
  const [loading, setLoading] = useState(Boolean(enabled) && peeked === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled) {
        ++reqIdRef.current;
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const reqId = ++reqIdRef.current;
      setSnapshot((old) => sameCommercialScope(old, branchId, days, endDate) ? old : null);
      const warm = !silent ? peekDashboardQueryCache(["commercial", branchId, days, ...(endDate ? [endDate] : [])]) : undefined;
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
          fetchLiveCommercialSnapshot({ branchId, days, endDate, bypassCache: silent,
            onPartialSnapshot:progressive?(partial)=>{
              if(reqId!==reqIdRef.current || !sameCommercialScope(partial,branchId,days,endDate))return;
              setSnapshot(old=>sameCommercialScope(old,branchId,days,endDate)&&!old.pendingSources&&hasVerifiedSales(old)?old:partial);
            }:undefined }),
          COMMERCIAL_LOAD_DEADLINE_MS,
          { __timedOut: true },
        );
        if (reqId !== reqIdRef.current) return;
        if (result?.__timedOut) {
          const hasEarly= sameCommercialScope(snapshotRef.current,branchId,days,endDate)&&snapshotRef.current?.pendingSources;
          if(hasEarly)setSnapshot(old=>old?.pendingSources?{...old,pendingSources:false,errors:["Remaining connected sources timed out."]}:old);
          setError(hasEarly?"Verified sales are shown. Remaining sources timed out; retry.":"Completed-order performance did not arrive. Retry.");
        } else if (result?.errors?.some((message) => message.startsWith("commerce_orders:"))) {
          const retained = sameCommercialScope(snapshotRef.current, branchId, days, endDate)
            && hasVerifiedSales(snapshotRef.current);
          setSnapshot((old) => {
            if (sameCommercialScope(old, branchId, days, endDate) && hasVerifiedSales(old)) {
              return old;
            }
            const unavailable = unavailableSalesSnapshot({branchId,days,endDate,errors:result.errors});
            return {...result,branchId,windowDays:days,requestedEndDate:endDate,orders:unavailable.orders,pendingSources:false};
          });
          setError(
            retained
              ? "Sales source failed to load. Retry; previously verified values are retained."
              : "Sales source failed to load. Sales figures are Unavailable; other verified sources are shown.",
          );
        } else {
          setSnapshot(result || null);
          if (result?.errors?.length) setError("Some connected sources could not be loaded. Retry for missing data.");
        }
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setSnapshot(old=>old?.pendingSources?{...old,pendingSources:false,errors:[err?.message||"Remaining sources failed."]}:old);
        setError(err?.message || "Unable to load live commercial snapshot.");
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [branchId, days, endDate, enabled, progressive],
  );

  useEffect(() => {
    load({ silent: false });
    return () => { reqIdRef.current++; };
  }, [load]);

  const reload = useCallback(() => {
    invalidateDashboardQueryCache("commercial|" + branchId);
    invalidateDashboardQueryCache("rpc|");
    return load({ silent: true });
  }, [load, branchId]);

  return {
    snapshot: enabled && sameCommercialScope(snapshot, branchId, days, endDate) ? snapshot : null,
    loading,
    refreshing,
    error,
    reload,
  };
}

export default useLiveCommercialData;

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildAllBranchGoogleMovement,
  fetchGoogleReviewSnapshots,
  upsertTodayGoogleReviewSnapshots,
} from "../utils/googleReviewSnapshotHistory";
import { reputationBranchIds, fetchLiveBranchReputation } from "../services/branchReputationService";

const EMPTY = { key: "", snapshots: [], loading: false, captureNote: null };

function scopedLiveMetrics(byBranch, ids) {
  return Object.fromEntries(ids.flatMap((id) => {
    const m = byBranch[id];
    return m && m.fromSnapshot !== true && !m.unavailable && !m.error && Number.isFinite(m.rating) && Number.isFinite(m.totalReviews)
      ? [[id, m]] : [];
  }));
}

/** Load complete stored history for the explicit authorized branch scope only. */
export function useGoogleReviewMovement({
  byBranch = {},
  branchIds = [],
  enabled = true,
  captureOnLoad = false,
  periodRange = "month",
} = {}) {
  const key = reputationBranchIds(enabled ? branchIds : []).join(",");
  const ids = useMemo(() => key ? key.split(",") : [], [key]);
  const keyRef = useRef(key);
  keyRef.current = key;
  const [state, setState] = useState(EMPTY);
  const reqId = useRef(0);
  const capturedRef = useRef(new Set());

  const reload = useCallback(async () => {
    const request = ++reqId.current;
    if (!key) {
      setState(EMPTY);
      return { data: [], error: null };
    }
    setState((prev) => ({key, snapshots: prev.key === key ? prev.snapshots : [], captureNote: prev.key === key ? prev.captureNote : null, loading:true}));
    try {
      const {data, error} = await fetchGoogleReviewSnapshots(ids);
      if (keyRef.current === key && request === reqId.current) {
        setState((prev) => ({key, snapshots:error ? [] : data, captureNote:error ? "Google snapshot history unavailable. Retry." : prev.captureNote, loading:false}));
      }
      return {data, error};
    } catch (error) {
      if (keyRef.current === key && request === reqId.current) setState({key, snapshots:[], captureNote:"Google snapshot history unavailable. Retry.", loading:false});
      return {data:[], error};
    }
  }, [key, ids]);

  useEffect(() => {
    reload();
    return () => { reqId.current += 1; };
  }, [reload]);

  const live = scopedLiveMetrics(byBranch, ids);
  const fingerprint = Object.entries(live).map(([id, m]) => `${id}:${m.rating}:${m.totalReviews}`).join("|");
  useEffect(() => {
    if (!captureOnLoad || !key || !fingerprint || capturedRef.current.has(fingerprint)) return;
    capturedRef.current.add(fingerprint);
    let cancelled = false;
    upsertTodayGoogleReviewSnapshots(live).then((result) => {
      if (cancelled || keyRef.current !== key) return;
      if (result?.skipped && result.reason === "auth_required") {
        setState((prev) => prev.key === key ? {...prev, captureNote:"Sign in to save daily Google snapshots."} : prev);
      } else if (!result?.skipped && !result?.error) {
        reload();
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [captureOnLoad, key, fingerprint, reload]);

  const current = state.key === key ? state : { ...EMPTY, loading: Boolean(key) };
  const movementList = useMemo(() => buildAllBranchGoogleMovement(current.snapshots, {periodRange})
    .filter((row) => ids.includes(row.branch_id)), [current.snapshots, periodRange, ids]);
  const movementByBranch = useMemo(() => Object.fromEntries(movementList.map((row) => [row.branch_id, row])), [movementList]);

  return {
    loading: current.loading,
    snapshots: current.snapshots,
    movementByBranch,
    movementList,
    captureNote: current.captureNote,
    reload,
    captureToday: async (metricsByBranch) => {
      if (!key) return {skipped:true, reason:"no_authorized_branches"};
      const candidate = metricsByBranch && Object.keys(metricsByBranch).length
        ? metricsByBranch
        : Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await fetchLiveBranchReputation(id)])));
      if (keyRef.current !== key) return {skipped:true, reason:"scope_changed"};
      const result = await upsertTodayGoogleReviewSnapshots(scopedLiveMetrics(candidate, ids));
      if (keyRef.current === key) await reload();
      return result;
    },
  };
}

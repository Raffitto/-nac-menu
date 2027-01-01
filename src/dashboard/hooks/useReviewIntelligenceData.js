import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { resolveReviewPlatformStatus } from "../../platform/engines/platformStatusEngine";
import { buildIntelligenceRangeContract } from "../../platform/engines/timeRangeEngine";
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import { fetchUnifiedReviewTruth, resolveReviewScope } from "../../lib/unifiedReviewTruth";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { useRbacOptional } from "../context/RbacContext";
import { rangeToHours, rangeToSince } from "../utils/rangeState";

const REVIEW_DEADLINE_MS = 12000;

function emptyReviewState(key, loading = true, error = "") {
  return {
    key, kpis: null, staffMerged: [], dailyTrend: [], branchScans: [],
    branchComparison: [], summary: null, integrity: null,
    loading, error, partial: Boolean(error), verified: false,
  };
}

/**
 * Shared review intelligence payload. A measured result is atomic and bound
 * to its account, authorized branch, date range and filter generation.
 */
export function useReviewIntelligenceData(options = {}) {
  const skip = Boolean(options.skip);
  const platform = usePlatformFiltersOptional();
  const rbac = useRbacOptional();
  const rbacProfile = rbac?.profile;
  const rawBranch = options.branch ?? platform?.branch ?? null;
  const reviewScope = useMemo(() => resolveReviewScope(rbacProfile, rawBranch), [rbacProfile, rawBranch]);
  const selectedRange = options.selectedRange ?? platform?.selectedRange ?? "today";
  const filterKey = options.filterKey ?? platform?.filterKey ??
    [reviewScope.networkWide ? "network" : reviewScope.queryBranch, selectedRange, platform?.language, platform?.shift, platform?.role].join("|");
  const authorized = Boolean(rbacProfile?.authenticated === true && !rbacProfile.assignmentPending &&
    (reviewScope.networkWide || reviewScope.queryBranch));
  const configured = isSupabaseConfigured();
  const requestKey = JSON.stringify([
    rbac?.session?.user?.id || rbacProfile?.userId || rbacProfile?.email || null,
    rbacProfile?.email || null, rbacProfile?.role || null,
    [...(rbacProfile?.permissions || [])].sort(), [...(rbacProfile?.branchIds || [])].sort(),
    rbacProfile?.authenticated, rbacProfile?.assignmentPending,
    reviewScope.mode, reviewScope.queryBranch, selectedRange, rangeToSince(selectedRange), filterKey, skip, configured,
  ]);
  const [state, setState] = useState(() => emptyReviewState(requestKey));
  const generation = useRef(0);
  const timerRef = useRef(null);
  const currentKey = useRef(requestKey);
  currentKey.current = requestKey;

  const load = useCallback(async () => {
    if (currentKey.current !== requestKey) return;
    const request = ++generation.current;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (skip || !configured || !authorized) {
      setState(emptyReviewState(requestKey, false, skip ? "" : !authorized ? "Review access unavailable." : "Review source unavailable."));
      return;
    }
    const isCurrent = () => request === generation.current && requestKey === currentKey.current;
    setState(previous => previous.key === requestKey && previous.verified
      ? { ...previous, loading: true, error: "", partial: false }
      : emptyReviewState(requestKey));

    let expired = false;
    const fail = (message) => {
      if (!isCurrent()) return;
      // Only a previously verified result with the *same* request scope may
      // remain visible, and it is explicitly marked as incomplete/stale.
      setState(previous => {
        if (!isCurrent()) return previous;
        return previous.key === requestKey && previous.verified
          ? { ...previous, loading: false, partial: true, error: `${message} Last verified result retained; retry.` }
          : emptyReviewState(requestKey, false, message);
      });
    };
    const timer = setTimeout(() => {
      expired = true;
      fail("Complete review metrics timed out; please retry.");
    }, REVIEW_DEADLINE_MS);
    timerRef.current = timer;

    try {
      const truth = await fetchUnifiedReviewTruth(supabase, {
        hours: rangeToHours(selectedRange), profile: rbacProfile, branch: rawBranch,
      });
      if (!isCurrent() || expired) return;
      const sameScope = truth?.scope?.mode === reviewScope.mode &&
        truth?.scope?.queryBranch === reviewScope.queryBranch;
      // The RPC's Today-only fallback is not the requested broader period.
      if (!truth?.summary || !sameScope || truth.partial) {
        fail(truth?.note || "Complete review summary is unavailable; please retry.");
        return;
      }
      setState(previous => isCurrent() ? {
        key: requestKey, verified: true, loading: false, partial: false,
        error: truth.note || "", summary: truth.summary, kpis: truth.kpis,
        staffMerged: truth.staffMerged || [], dailyTrend: truth.dailyTrend || [],
        branchComparison: truth.branchComparison || [], branchScans: truth.branchScans || [],
        integrity: truth.integrity || null,
      } : previous);
    } catch (error) {
      if (!expired) fail(error?.message || "Failed to load review data");
    } finally {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    }
  }, [requestKey, skip, configured, authorized, rawBranch, selectedRange, rbacProfile, reviewScope]);

  useEffect(() => {
    load();
    return () => {
      generation.current += 1;
      clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [load]);

  // Render-time scope gate: an account/branch/date change must not paint the
  // previous result even once while the effect schedules the new query.
  const visible = useMemo(() => state.key === requestKey ? state : emptyReviewState(
    requestKey, !skip && configured && authorized,
    skip ? "" : !authorized ? "Review access unavailable." : !configured ? "Review source unavailable." : "",
  ), [state, requestKey, skip, configured, authorized]);
  const { kpis, staffMerged, dailyTrend, branchScans, branchComparison, summary,
    integrity, loading, error, partial } = visible;
  const rangeContract = useMemo(() => buildIntelligenceRangeContract(selectedRange), [selectedRange]);
  const platformStatus = useMemo(() => resolveReviewPlatformStatus({
    partial, note: error || summary?._note, kpis, loading,
  }), [partial, error, summary?._note, kpis, loading]);

  return useMemo(() => ({
    branch: reviewScope.displayBranch, networkWide: reviewScope.networkWide, scope: reviewScope,
    selectedRange, filterKey, rangeContract, kpis, staffMerged, dailyTrend, branchScans,
    branchComparison, summary, integrity, loading, error, partial, platformStatus, reload: load,
  }), [reviewScope, selectedRange, filterKey, rangeContract, kpis, staffMerged, dailyTrend,
    branchScans, branchComparison, summary, integrity, loading, error, partial, platformStatus, load]);
}

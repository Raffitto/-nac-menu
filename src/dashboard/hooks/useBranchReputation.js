import { useEffect, useMemo, useState } from "react";
import {
  fetchLatestBranchReputation,
  fetchLiveBranchReputation,
  reputationBranchIds,
  selectBranchReputation,
} from "../services/branchReputationService";

const EMPTY = Object.freeze({ key: "", byBranch: {}, loadingByBranch: {} });

/** Explicitly scoped read-only reputation for the Branches management view. */
export default function useBranchReputation(allowedIds) {
  const key = reputationBranchIds(allowedIds).join(",");
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    const targetIds = key ? key.split(",") : [];
    let cancelled = false;
    setState({
      key,
      byBranch: {},
      loadingByBranch: Object.fromEntries(targetIds.map((id) => [id, true])),
    });

    for (const id of targetIds) {
      let snapshot = null;
      let live = null;
      let snapshotDone = false;
      let liveDone = false;
      const publish = () => {
        if (cancelled) return;
        const selected = selectBranchReputation(snapshot, live);
        setState((previous) => previous.key !== key ? previous : {
          key,
          byBranch: { ...previous.byBranch, [id]: selected },
          loadingByBranch: {
            ...previous.loadingByBranch,
            [id]: !snapshotDone || !liveDone,
          },
        });
      };
      fetchLatestBranchReputation(id).then(
        (result) => { snapshot = result; },
        () => { snapshot = null; },
      ).finally(() => { snapshotDone = true; publish(); });
      fetchLiveBranchReputation(id).then(
        (result) => { live = result; },
        () => { live = null; },
      ).finally(() => { liveDone = true; publish(); });
    }

    return () => { cancelled = true; };
  }, [key]);

  // Do not paint previously authorized data on the render before cleanup runs.
  return useMemo(() => state.key === key ? state : {
    key,
    byBranch: {},
    loadingByBranch: Object.fromEntries((key ? key.split(",") : []).map((id) => [id, true])),
  }, [state, key]);
}

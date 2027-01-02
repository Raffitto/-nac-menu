import { useCallback, useRef, useState } from "react";
import { withDeadline } from "../../lib/fetchDeadline";
import {
  REORDER_UNAVAILABLE, canonicalOrder, sameOrder, singleSectionPermutation, guestDisplayOrder, knownGuestOrderMode, orderDraftMatchesSection,
  listMenuReorderDrafts, stageMenuReorder, publishMenuReorderDrafts, discardMenuReorderDrafts,
} from "../../lib/menuReorderDrafts";

const empty = (key) => ({ key, drafts: [], available: false, loading: false, error: "" });

/**
 * Private order state is scoped to the current account and branch; asynchronous
 * responses from earlier scopes cannot populate the current menu, and the
 * write lock prevents parallel replacement or accidental duplicate publication.
 */
export default function usePrivateMenuReorder({ branch, accountScope, enabled }) {
  const key = JSON.stringify([accountScope, branch, enabled]);
  const scopeRef = useRef(key);
  scopeRef.current = key;
  const stateRef = useRef(empty(key));
  const [state, setState] = useState(stateRef.current);
  const [busy, setBusy] = useState(false);
  const lock = useRef(null);
  const request = useRef(0);
  const keys = useRef(new Map());

  const commit = useCallback((next) => {
    if (scopeRef.current !== key) return;
    stateRef.current = next;
    setState(next);
  }, [key]);

  const refresh = useCallback(async () => {
    if (!enabled || !branch) {
      commit(empty(key));
      return null;
    }
    if (lock.current) return stateRef.current.key === key ? stateRef.current.drafts : null;
    const req = ++request.current;
    commit({ ...empty(key), loading: true });
    try {
      const drafts = await withDeadline(listMenuReorderDrafts(branch), 5000, REORDER_UNAVAILABLE);
      if (req !== request.current || scopeRef.current !== key) return null;
      commit({ key, drafts, available: true, loading: false, error: "" });
      return drafts;
    } catch (error) {
      if (req === request.current && scopeRef.current === key)
        commit({ ...empty(key), error: error.message || REORDER_UNAVAILABLE });
      return null;
    }
  }, [branch, enabled, key, commit]);

  const acquire = useCallback(() => {
    if (!enabled || scopeRef.current !== key || !stateRef.current.available || stateRef.current.key !== key)
      throw new Error(REORDER_UNAVAILABLE);
    if (lock.current) throw new Error("Another private order operation is still in progress.");
    const token = Symbol("private-reorder");
    lock.current = token;
    // Invalidate any read that started before this write.
    request.current += 1;
    setBusy(true);
    return token;
  }, [enabled, key]);

  const release = useCallback((token) => {
    if (lock.current === token) {
      lock.current = null;
      setBusy(false);
    }
  }, []);

  const stageTransition = useCallback(async (beforeSections, afterSections) => {
    const change = singleSectionPermutation(beforeSections, afterSections);
    if (!change) return null;
    const token = acquire();
    try {
      const previousState = stateRef.current;
      const draft = previousState.drafts.find(row => row.section_id === change.sectionId);
      const section = beforeSections.find(row => row.id === change.sectionId);
      const currentCanonical = canonicalOrder(section?.items || []);
      const currentDisplay = guestDisplayOrder(section);
      if (!knownGuestOrderMode(section?.guest_order_mode)) throw new Error(REORDER_UNAVAILABLE);
      // Raw CAS and displayed legacy order are distinct. Never stage over a
      // newer rank/mode or changed canonical base.
      if (draft ? !orderDraftMatchesSection(draft,section) || !sameOrder(draft.desired_order, change.previous)
        : !sameOrder(currentDisplay, change.previous))
        throw new Error("Order changed since review. Reload the menu to edit the latest private draft.");
      const baseOrder = draft ? draft.base_order : currentCanonical;
      if (sameOrder(currentDisplay, change.desired)) {
        if (!draft) return null;
        await discardMenuReorderDrafts(branch, [draft.id]);
        commit({ ...previousState, drafts: previousState.drafts.filter(row => row.id !== draft.id) });
        return { discarded: true };
      }
      const next = await stageMenuReorder({ branch, sectionId: change.sectionId,
        desiredOrder: change.desired, baseOrder, baseDisplayOrder:currentDisplay, expectedGuestOrderMode:section.guest_order_mode, expectedDraftId: draft?.id || null });
      commit({ ...previousState, drafts: [...previousState.drafts.filter(row => row.section_id !== change.sectionId), next] });
      return next;
    } finally { release(token); }
  }, [branch, acquire, release, commit]);

  const applySelected = useCallback(async (action, selectedIds) => {
    if (action !== "publish" && action !== "discard") throw new Error("Unsupported private order operation.");
    const token = acquire();
    try {
      const previousState = stateRef.current;
      const requested = [...new Set(selectedIds)];
      const chosen = requested.map(id => previousState.drafts.find(row => row.id === id));
      if (!requested.length || chosen.some(row => !row))
        throw new Error("The selected drafts changed. Reload the private order list before retrying.");
      const selectionKey = JSON.stringify([key, [...requested].sort()]);
      let receipt;
      if (action === "publish") {
        if (!keys.current.has(selectionKey)) keys.current.set(selectionKey,
          globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);
        receipt = await publishMenuReorderDrafts(branch, requested, keys.current.get(selectionKey));
      } else {
        receipt = await discardMenuReorderDrafts(branch, requested);
      }
      commit({ ...previousState, drafts: previousState.drafts.filter(row => !requested.includes(row.id)) });
      return { receipt, chosen, scopeStillCurrent: scopeRef.current === key };
    } finally { release(token); }
  }, [branch, key, acquire, release, commit]);

  return { ...(state.key === key ? state : empty(key)), busy, refresh, stageTransition, applySelected };
}

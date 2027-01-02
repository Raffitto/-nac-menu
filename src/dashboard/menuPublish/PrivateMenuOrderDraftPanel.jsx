import React, { useEffect, useMemo, useState } from "react";
import { describeOrderDraft } from "../../lib/menuReorderDrafts";

/** Separates isolated order drafts from historical snapshot differences. */
export default function PrivateMenuOrderDraftPanel({
  drafts = [], available = false, loading = false, error = "", busy = false,
  snapshot = null, readOnly = false, onAction,
}) {
  const [selected, setSelected] = useState([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const draftKey = drafts.map(row => row.id).join("|");
  const entries = useMemo(() => drafts.map(draft => ({ draft, ...describeOrderDraft(draft, snapshot) })), [drafts, snapshot]);
  useEffect(() => { setSelected([]); setConfirmDiscard(false); }, [draftKey]);
  const picked = entries.filter(row => selected.includes(row.draft.id));
  const canPublish = available && !loading && !busy && !readOnly && typeof onAction === "function"
    && picked.length > 0 && picked.every(row => row.comparable);
  const canDiscard = available && !loading && !busy && !readOnly && typeof onAction === "function" && picked.length > 0;
  const apply = (action) => {
    if (action === "publish" && !canPublish || action === "discard" && !canDiscard) return;
    if (action === "discard" && !confirmDiscard) { setConfirmDiscard(true); return; }
    setConfirmDiscard(false);
    onAction(action, picked.map(row => row.draft.id));
  };
  return (
    <section className="mm-private-order-drafts" aria-label="Private order drafts" data-testid="private-order-drafts">
      <h3>Private order drafts</h3>
      <p>These section orders are isolated from the guest menu until you publish them. A complete section order includes every affected placement, even hidden ones. Publishing only selected drafts changes their order; unrelated tracked differences stay unverified.</p>
      {loading ? <p role="status">Loading private order drafts…</p> : !available ? (
        <p role="status">{readOnly ? "Private order editing is not available for this role." : error || "Private order service unavailable. Reordering is disabled, not applied directly to the guest menu."}</p>
      ) : !entries.length ? <p>No private order drafts. Move an item up/down or drag within its section to stage one.</p> : <>
        <p role="status">{picked.length} of {entries.length} private order drafts selected</p>
        <ul className="mm-publish-diff-details mm-private-order-list">
          {entries.map(({draft, sectionName, comparable, movements}) => (
            <li key={draft.id}>
              <label className="mm-private-order-choice">
                <input type="checkbox" aria-label={`Select order draft for ${sectionName}`} checked={selected.includes(draft.id)}
                  disabled={busy || readOnly}
                  onChange={e=>{setConfirmDiscard(false);setSelected(prev=>e.target.checked?[...prev,draft.id]:prev.filter(id=>id!==draft.id));}}/>
                <span><strong>{sectionName}</strong><small>{draft.desired_order.length} placements · {movements.length} changed positions</small></span>
              </label>
              {!comparable && <p role="status">Current section or base order not verified. Publish blocked; you may discard this private draft.</p>}
              <ul>{movements.map(move=><li key={move.id}>{move.name}: position {move.from} → {move.to}</li>)}</ul>
            </li>
          ))}
        </ul>
        {confirmDiscard && <div role="alert">Discard {picked.length} private order draft(s)? This removes only the selected private intent and does not roll back guest records.</div>}
        <div className="mm-sheet-actions">
          {confirmDiscard && <button type="button" className="mm-btn mm-btn-secondary" onClick={()=>setConfirmDiscard(false)}>Keep drafts</button>}
          <button type="button" className="mm-btn mm-btn-secondary" disabled={!canDiscard} onClick={()=>apply("discard")}>{confirmDiscard?"Confirm discard":"Discard selected drafts"}</button>
          <button type="button" className="mm-btn mm-btn-primary" data-testid="publish-private-order-drafts" disabled={!canPublish} onClick={()=>apply("publish")}>{busy?"Working…":"Publish selected order drafts"}</button>
        </div>
      </>}
    </section>
  );
}

import React, { useState } from "react";
import { orderDraftMatchesSection } from "../../lib/menuReorderDrafts";

/** A full section order is the smallest atomic unit; adjacent controls never
 * publish unrelated edits or write canonical rows outside the selected RPC. */
export default function InlinePrivateMenuOrder({ draft, section, disabled, onAction }) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const items = section.items || [];
  const valid = orderDraftMatchesSection(draft,section);
  const names = new Map(items.map(item => [item.id, item.name_en || item.id]));
  const moves = draft.desired_order.flatMap((id, to) => {
    const from = draft.base_display_order.indexOf(id);
    return from === to ? [] : [{ id, name: names.get(id) || id, from: from + 1, to: to + 1 }];
  });
  const name = section.name_en || "section";
  return (
    <div className="mm-inline-order-draft" role="group" aria-label={`Private order for ${name}`} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <div className="mm-inline-order-copy">
        <strong>Order draft · {moves.length} changed positions</strong>
        <span>Guests still see the current displayed order. Publish only this section’s order, including shifted or hidden items. Publishing makes this section use the selected manual order.</span>
        {!valid && <span role="status">Current order changed or is incomplete. Reload before publishing, or discard this draft.</span>}
        <details><summary>Review affected positions</summary><ul>{moves.map(move => <li key={move.id}>{move.name}: {move.from} → {move.to}</li>)}</ul></details>
      </div>
      <div className="mm-inline-order-actions">
        {confirmDiscard && <span role="status">Discard this private order only?</span>}
        {confirmDiscard && <button type="button" className="mm-btn mm-btn-secondary" onClick={() => setConfirmDiscard(false)}>Keep draft</button>}
        <button type="button" className="mm-btn mm-btn-secondary" disabled={disabled}
          aria-label={`${confirmDiscard ? "Confirm discard" : "Discard order draft for"} ${name}`}
          onClick={() => { if (!confirmDiscard) setConfirmDiscard(true); else { setConfirmDiscard(false); onAction("discard", [draft.id]); } }}>
          {confirmDiscard ? "Confirm discard" : "Discard draft"}
        </button>
        <button type="button" className="mm-btn mm-btn-primary" aria-label={`Publish order for ${name}`}
          disabled={disabled || !valid || confirmDiscard} onClick={() => onAction("publish", [draft.id])}>Publish order</button>
      </div>
    </div>
  );
}

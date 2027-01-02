import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { summarizeDiffForPublish } from "../../lib/menuPublishDiff";
import PrivateMenuOrderDraftPanel from "./PrivateMenuOrderDraftPanel";
import InlinePrivateItemEdit from "./InlinePrivateItemEdit";

export default function MenuPublishDiffSheet({
  open, diff, liveVersion = null, publishing = false, readOnly = false,
  loading = false, error = "", onClose,
  privateDrafts = [], privateAvailable = false, privateLoading = false, privateError = "", privateBusy = false, currentSnapshot = null, onPrivateAction,
  baselineScope = "", branchLabel = "", onResetBaseline,
  privateItemEdits = [], privateItemEditAvailable = false, privateItemEditLoading = false, onPrivateItemAction,
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState([]);
  const [confirmBaseline, setConfirmBaseline] = useState(false);
  const rows = diff?.reviewChanges || diff?.changes || [];
  const summary = useMemo(() => summarizeDiffForPublish(diff), [diff]);
  const visible = rows.filter((row) =>
    [row.title, row.category, ...(row.summaryLines || []), ...(row.fieldChanges || []).map(c => c.field)]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => { setPicked([]); setQuery(""); setConfirmBaseline(false); }, [open, diff, baselineScope]);
  if (!open) return null;
  const selected = picked.filter(id => rows.some(row => row.id === id));
  return (
    <div className="mm-sheet-backdrop" onClick={onClose} data-testid="publish-diff-sheet">
      <div className="mm-sheet mm-publish-diff-sheet" role="dialog" aria-modal="true" aria-label="Review private orders and tracked menu differences" onClick={e=>e.stopPropagation()}>
        <div className="mm-sheet-header">
          <div><h3>{loading ? "Loading change review…" : error ? "Change review unavailable" : `${rows.length} tracked item differences`}</h3>
            <p className="mm-publish-diff-meta">{liveVersion != null ? `Compared to last verified version ${liveVersion}` : "No verified publication baseline"}</p>
          </div>
          <button type="button" className="mm-btn mm-btn-secondary" onClick={onClose} aria-label="Close"><X size={14}/></button>
        </div>
        <PrivateMenuOrderDraftPanel drafts={privateDrafts} available={privateAvailable} loading={privateLoading} error={privateError} busy={privateBusy} snapshot={currentSnapshot} readOnly={readOnly} onAction={onPrivateAction} />
        {typeof onPrivateItemAction === "function" && <section className="mm-private-order-drafts" aria-label="Private item edits"><h3>Private item edits</h3>
          <p>Private content changes are placement-specific unless explicitly staged for all linked placements.</p>
          {privateItemEditLoading ? <p>Loading private item edits…</p> : !privateItemEditAvailable ? <p>Private content editing is unavailable.</p> : !privateItemEdits.length ? <p>No private item edits.</p> : privateItemEdits.map(draft=>{
            const item=(currentSnapshot?.menu_items||[]).find(row=>row.id===draft.item_id);
            return <InlinePrivateItemEdit key={draft.id} draft={draft} item={item||{id:draft.item_id,name_en:draft.changes.name_en||"Item details unavailable"}} catalogueSnapshot={currentSnapshot}
              disabled={privateBusy||readOnly} allowPublish={Boolean(item)&&!loading&&!error} onAction={onPrivateItemAction}/>;
          })}
        </section>}
        <h3>Historical tracked differences</h3>
        <div className="mm-publish-diff-risk" role="status">
          <AlertTriangle size={16} aria-hidden="true"/>
          These historical differences are not guaranteed to be unpublished or hidden from guests. Selection below is for review only; publish and discard are disabled for these historical rows. Use only the separate private order draft section for isolated publishing or discard.
        </div>
        {loading ? <p role="status">Loading current branch and verified version…</p> : error ? <p role="alert">{error}</p> : <>
          {summary.bullets.length > 0 && <ul className="mm-publish-diff-bullets">{summary.bullets.map(bullet => <li key={bullet}>{bullet}</li>)}</ul>}
          <label>Find an item or change <input type="search" aria-label="Find an item or change" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Brownie, reorder, price…" style={{width:"100%",margin:"6px 0"}} /></label>
          <p role="status">{visible.length} of {rows.length} tracked differences · {selected.length} selected for review</p>
          <button type="button" className="mm-btn mm-btn-secondary" onClick={()=>setPicked([])} disabled={!selected.length}>Clear review selection</button>
          <ul className="mm-publish-diff-details">
          {visible.map(change => <li key={change.id} style={{padding:"8px 0"}}>
            <label style={{display:"flex",gap:8,alignItems:"flex-start"}}>
              <input type="checkbox" checked={selected.includes(change.id)} onChange={e=>setPicked(prev=>e.target.checked?[...prev,change.id]:prev.filter(id=>id!==change.id))}/>
              <span><strong>{change.title}</strong> · {change.category || change.kind}</span>
            </label>
            <ul>{(change.summaryLines || []).map((line,index)=><li key={index}>{line}</li>)}</ul>
          </li>)}
          </ul>
          {!visible.length && <p className="mm-publish-diff-empty">No matching tracked differences.</p>}
        </>}
        {typeof onResetBaseline === "function" && !readOnly && <div className="mm-review-baseline" role="group" aria-label="Start fresh with current menu">
          <strong>Start fresh</strong>
          <p>Clear tracked historical differences for {branchLabel || "this branch"} by recording the current menu as the verified review baseline. This does not change the guest menu, restore earlier content, delete audit history, or discard private order drafts.</p>
          {confirmBaseline && <p role="status">Confirm recording the current guest menu as the new baseline?</p>}
          <div className="mm-sheet-actions">
            {confirmBaseline && <button type="button" className="mm-btn mm-btn-secondary" disabled={publishing} onClick={()=>setConfirmBaseline(false)}>Keep history</button>}
            <button type="button" className="mm-btn mm-btn-secondary" disabled={publishing || privateBusy || loading || Boolean(error) || !diff?.hasChanges}
              onClick={()=>{if (!confirmBaseline) setConfirmBaseline(true); else {setConfirmBaseline(false);onResetBaseline();}}}>{publishing ? "Verifying baseline…" : confirmBaseline ? "Confirm clear reviewed history" : "Clear reviewed history"}</button>
          </div>
        </div>}
        <div className="mm-sheet-actions">
          <button type="button" className="mm-btn mm-btn-secondary" onClick={onClose}>Keep editing</button>
          <button type="button" className="mm-btn mm-btn-primary" data-testid="confirm-publish-changes" disabled title="Selective publication requires verified server-side isolation">{publishing ? "Publishing…" : "Publish historical selection unavailable"}</button>
        </div>
      </div>
    </div>
  );
}

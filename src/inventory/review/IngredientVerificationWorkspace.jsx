import React, { useEffect, useMemo, useState } from "react";
import { decideIngredientProposal, loadIngredientProposals } from "./proposalClient";

export default function IngredientVerificationWorkspace({
  branchId = "khobar",
  loadProposals = loadIngredientProposals,
  decideProposal = decideIngredientProposal,
}) {
  const [query, setQuery] = useState("");
  const [confidence, setConfidence] = useState("");
  const [status, setStatus] = useState("proposed");
  const [payload, setPayload] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(nextStatus = status) {
    setBusy(true);
    const result = await loadProposals({ status: nextStatus, query, confidence });
    setPayload(result);
    setBusy(false);
    setSelected(new Set());
  }

  useEffect(() => {
    refresh("proposed");
    // Initial load only; later refreshes are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = payload?.ok ? payload.rows || [] : [];
  const visible = useMemo(() => rows, [rows]);

  if (payload && !payload.ok) {
    const text = payload.reason === "manager_required"
      ? "Ingredient verification is limited to managers."
      : payload.reason === "branch_isolated"
        ? "Khobar ingredient proposals stay inside the Khobar branch."
        : payload.reason === "session_missing"
          ? "Sign in is required before proposals can be shown."
          : "Ingredient proposals are not available.";
    return <p className="inv-empty">{text}</p>;
  }

  if (!payload) return <p className="inv-empty">Loading ingredient proposals.</p>;

  async function decide(action, proposalIds, confirmAmbiguous = false) {
    setBusy(true);
    let last = null;
    if (proposalIds.length > 1) {
      last = await decideProposal({
        action: "bulk",
        decision: action,
        proposalIds,
        confirmAmbiguous,
      });
    } else {
      last = await decideProposal({
        action,
        proposalId: proposalIds[0],
        confirmAmbiguous,
      });
    }
    setBusy(false);
    if (!last?.ok) {
      setMessage(last?.reason || "decision_failed");
      return;
    }
    setMessage(action === "verify" ? "Verified identities remain inactive." : "Rejected proposals recorded.");
    await refresh(status);
  }

  return (
    <section aria-label="Ingredient verification" data-testid="ingredient-verification-workspace">
      <h2>Ingredient verification</h2>
      <p>All 917 packaged proposals stay inactive until a manager verifies a typed Foodics identity. Bulk verify skips ambiguous SKUs unless confirmed.</p>
      <p>
        Proposed {payload.counts?.proposed ?? "—"}. Ambiguous {payload.counts?.ambiguous ?? "—"}.
        Verified {payload.counts?.verified ?? "—"}. Rejected {payload.counts?.rejected ?? "—"}.
      </p>
      <div>
        <label>
          Search
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search ingredient proposals" />
        </label>
        <label>
          Confidence
          <select value={confidence} onChange={(event) => setConfidence(event.target.value)} aria-label="Filter confidence">
            <option value="">All</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label>
          Queue
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              refresh(event.target.value);
            }}
            aria-label="Proposal queue"
          >
            <option value="proposed">Proposed</option>
            <option value="ambiguous">Ambiguous</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => refresh(status)}>Refresh</button>
      </div>
      {message ? <p>{message}</p> : null}
      {status === "proposed" || status === "ambiguous" ? (
        <div>
          <button
            type="button"
            disabled={busy || selected.size === 0}
            onClick={() => decide("verify", [...selected], status === "ambiguous")}
          >
            Verify selected
          </button>
          <button type="button" disabled={busy || selected.size === 0} onClick={() => decide("reject", [...selected])}>
            Reject selected
          </button>
        </div>
      ) : null}
      <ul>
        {visible.map((proposal) => (
          <li key={proposal.proposalId}>
            {(status === "proposed" || status === "ambiguous") ? (
              <input
                type="checkbox"
                checked={selected.has(proposal.proposalId)}
                aria-label={`Select ${proposal.name || proposal.identity}`}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(proposal.proposalId);
                  else next.delete(proposal.proposalId);
                  setSelected(next);
                }}
              />
            ) : null}
            <strong>{proposal.name || proposal.identity}</strong>
            <span> {proposal.identity}</span>
            {proposal.family ? <span> {proposal.family}</span> : null}
            {proposal.linkedRecipeIdentity ? <span> {proposal.linkedRecipeIdentity}</span> : null}
            <span> usage {proposal.usageCount ?? "—"}</span>
            <span> confidence {proposal.confidence}</span>
            {proposal.humanCode ? <span> {proposal.humanCode}</span> : null}
            {proposal.ambiguousSku ? <span> ambiguous SKU</span> : null}
            {(status === "proposed" || status === "ambiguous") ? (
              <>
                <button type="button" disabled={busy} onClick={() => decide("verify", [proposal.proposalId], proposal.ambiguousSku === true)}>Verify identity</button>
                <button type="button" disabled={busy} onClick={() => decide("reject", [proposal.proposalId])}>Reject</button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <h3>Audit history</h3>
      <ul>
        {(payload.audit || []).slice(0, 20).map((entry, index) => (
          <li key={`${entry.at}-${index}`}>{entry.action} {entry.identity} {entry.humanCode || ""}</li>
        ))}
      </ul>
    </section>
  );
}

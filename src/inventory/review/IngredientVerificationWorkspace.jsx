import React, { useMemo, useState } from "react";
import { applyManagerIngredientDecision } from "./ingredientProposals";
import { createIngredientRegistry } from "./ingredientRegistry";

export default function IngredientVerificationWorkspace({
  proposalsDocument = null,
  role = null,
  branchId = "khobar",
  branchIds = [],
}) {
  const [query, setQuery] = useState("");
  const [registry] = useState(() => createIngredientRegistry());
  const [audit, setAudit] = useState([]);
  const [rows, setRows] = useState(proposalsDocument?.proposals || []);
  const [message, setMessage] = useState("");

  const authorized = ["ceo", "super_admin", "ops_manager", "branch_manager", "cost_controller"].includes(role)
    && branchId === "khobar"
    && branchIds.includes("khobar");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => [row.name, row.sku, row.identity].join(" ").toLowerCase().includes(needle));
  }, [query, rows]);

  if (!authorized) {
    return <p className="inv-empty">Ingredient verification is limited to Khobar managers.</p>;
  }

  function decide(proposal, action) {
    const result = applyManagerIngredientDecision({
      registry,
      proposal,
      decision: {
        action,
        nacIngredientId: action === "verify" ? crypto.randomUUID() : null,
        confirmAmbiguous: true,
        note: action,
      },
      actor: { role, email: "manager@local" },
    });
    if (!result.ok) {
      setMessage(result.reason);
      return;
    }
    setAudit((current) => [...result.audit, ...current]);
    setRows((current) => current.filter((row) => row.proposalId !== proposal.proposalId));
    setMessage(action === "verify" ? `Verified ${result.record.humanCode}` : `Rejected ${proposal.identity}`);
  }

  return (
    <section aria-label="Ingredient verification" data-testid="ingredient-verification-workspace">
      <h2>Ingredient verification</h2>
      <p>Proposals stay inactive until a manager verifies a typed Foodics identity. SKU alone does not merge records.</p>
      <label>
        Search
        <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search ingredient proposals" />
      </label>
      {message ? <p>{message}</p> : null}
      <p>{visible.length} proposals. {proposalsDocument?.ambiguousQueue?.length || 0} ambiguous identities remain queued.</p>
      <ul>
        {visible.map((proposal) => (
          <li key={proposal.proposalId}>
            <strong>{proposal.name || proposal.identity}</strong>
            <span> {proposal.identity}</span>
            <span> usage {proposal.usageCount}</span>
            <span> confidence {proposal.confidence}</span>
            <button type="button" onClick={() => decide(proposal, "verify")}>Verify identity</button>
            <button type="button" onClick={() => decide(proposal, "reject")}>Reject</button>
          </li>
        ))}
      </ul>
      <h3>Audit history</h3>
      <ul>
        {audit.map((entry, index) => (
          <li key={`${entry.at}-${index}`}>{entry.action} {entry.identity} {entry.humanCode || ""}</li>
        ))}
      </ul>
    </section>
  );
}

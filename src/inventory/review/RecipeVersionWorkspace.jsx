import React, { useState } from "react";
import { evaluateDraftApprovalReadiness, proposeRecipeDraftVersion } from "./recipeDraftVersion";
import { calculateRecipeEvidenceCost, foodCostPercentage } from "./costIntelligence";

export default function RecipeVersionWorkspace({
  document = null,
  mappings = {},
  role = null,
  branchIds = [],
  branchId = "khobar",
}) {
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");

  if (!document) return <p className="inv-empty">Load recipe evidence before drafting a version.</p>;
  const recipes = [...(document.reviewable || []), ...(document.blocked || [])];
  const selected = recipes.find((recipe) => recipe.productIdentity === selectedId) || null;

  function draftSelected() {
    if (!selected) return;
    const result = proposeRecipeDraftVersion({
      recipe: selected,
      mappings,
      actor: { role, email: "manager@local" },
    });
    if (!result.ok) {
      setMessage(result.reason);
      setDraft(null);
      return;
    }
    setDraft(result.draft);
    setMessage(`Draft ${result.draft.readiness}`);
  }

  const approval = draft
    ? evaluateDraftApprovalReadiness({
      draft,
      role,
      branchIds,
      branchId,
      explicitApproval: null,
    })
    : null;
  const cost = selected
    ? calculateRecipeEvidenceCost({ lines: selected.lines, costByIngredient: {} })
    : null;

  return (
    <section aria-label="Recipe version management" data-testid="recipe-version-workspace">
      <h2>Recipe versions</h2>
      <p>Recovered recipes remain unapproved. A draft never posts consumption.</p>
      <p>{document.counts?.reviewable || 0} reviewable. {document.counts?.blocked || 0} blocked.</p>
      <ul>
        {(document.reviewable || []).map((recipe) => (
          <li key={recipe.productIdentity}>
            <button type="button" onClick={() => setSelectedId(recipe.productIdentity)}>{recipe.productName}</button>
            <span> unapproved</span>
          </li>
        ))}
      </ul>
      <h3>Blocked recipes</h3>
      <ul>
        {(document.blocked || []).map((recipe) => (
          <li key={recipe.productIdentity}>
            <button type="button" onClick={() => setSelectedId(recipe.productIdentity)}>{recipe.productName}</button>
            <span> {recipe.blockingReasons.join(", ")}</span>
          </li>
        ))}
      </ul>
      {selected ? (
        <article>
          <h3>{selected.productName}</h3>
          <p>Approval status: unapproved. Effective version: missing.</p>
          <p>Missing costs: {cost?.missingCosts}. Operational food cost: {cost?.operationalFoodCost ?? "unavailable"}.</p>
          <p>Food cost percentage: {foodCostPercentage({ foodCost: cost?.operationalFoodCost, sellPrice: null }) ?? "unavailable"}.</p>
          <button type="button" onClick={draftSelected}>Propose draft version</button>
        </article>
      ) : null}
      {message ? <p>{message}</p> : null}
      {draft ? (
        <article>
          <h3>Draft {draft.draftId}</h3>
          <p>Readiness: {draft.readiness}. Blockers: {draft.blockers.join(", ") || "none"}.</p>
          <p>Approval permitted: {String(approval?.permitted)}. Consumption eligible: {String(approval?.consumptionEligible)}.</p>
        </article>
      ) : null}
    </section>
  );
}

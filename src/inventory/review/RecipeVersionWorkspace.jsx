import React, { useEffect, useState } from "react";
import { loadRecipeReview } from "./recipeReviewClient";
import { loadIngredientProposals } from "./proposalClient";
import { createRecipeDraft } from "./draftClient";
import { evaluateDraftApprovalReadiness, proposeRecipeDraftVersion } from "./recipeDraftVersion";
import { calculateRecipeEvidenceCost, classifyEvidenceCost, foodCostPercentage } from "./costIntelligence";

export default function RecipeVersionWorkspace({
  branchId = "khobar",
  loadReview = loadRecipeReview,
  loadMappings = loadIngredientProposals,
  persistDraft = createRecipeDraft,
}) {
  const [document, setDocument] = useState(null);
  const [mappings, setMappings] = useState({});
  const [registry, setRegistry] = useState([]);
  const [exceptionStatus, setExceptionStatus] = useState(null);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      loadReview(),
      loadMappings({ status: "verified" }),
    ]).then(([review, verified]) => {
      if (!active) return;
      if (!review.ok) {
        setError(review.reason || "forbidden");
        return;
      }
      setDocument(review.document);
      setExceptionStatus(review.exceptionStatus || null);
      const map = {};
      for (const row of verified.ok ? verified.rows || [] : []) {
        const identity = row.identity || `${row.recordType}:${row.nativeFoodicsId}`;
        map[identity] = { nacIngredientId: row.id, humanCode: row.humanCode };
      }
      setMappings(map);
      setRegistry(verified.ok ? verified.rows || [] : []);
    });
    return () => {
      active = false;
    };
  }, [loadReview, loadMappings]);

  if (error) {
    const text = error === "manager_required"
      ? "Recipe versions are limited to managers."
      : error === "branch_isolated"
        ? "Khobar recipe evidence stays inside the Khobar branch."
        : "Recipe evidence is not available.";
    return <p className="inv-empty">{text}</p>;
  }
  if (!document) return <p className="inv-empty">Loading recipe evidence.</p>;

  const recipes = [...(document.reviewable || []), ...(document.blocked || [])];
  const selected = recipes.find((recipe) => recipe.productIdentity === selectedId) || null;

  async function draftSelected() {
    if (!selected) return;
    const lineMappings = {};
    for (const line of selected.lines || []) {
      if (mappings[line.ingredientIdentity]) lineMappings[line.ingredientIdentity] = mappings[line.ingredientIdentity];
    }
    const persisted = await persistDraft({
      recipe: selected,
      mappings: lineMappings,
      effectiveFrom: effectiveFrom || null,
    });
    if (persisted?.ok && persisted.draft) {
      setDraft(persisted.draft);
      setMessage(`Draft ${persisted.draft.readiness || "saved"} (inactive, unapproved)`);
      return;
    }
    const result = proposeRecipeDraftVersion({
      recipe: selected,
      registry,
      mappings: lineMappings,
      actor: { role: "branch_manager", email: "manager@local" },
      effectiveFrom: effectiveFrom || null,
    });
    if (!result.ok) {
      setMessage(persisted?.reason || result.reason);
      setDraft(null);
      return;
    }
    setDraft(result.draft);
    setMessage(`Draft ${result.draft.readiness} (local preview; API: ${persisted?.reason || "unavailable"})`);
  }

  const approval = draft
    ? evaluateDraftApprovalReadiness({
      draft,
      role: "branch_manager",
      branchIds: ["khobar"],
      branchId,
      explicitApproval: effectiveFrom
        ? { confirmed: true, role: "branch_manager", effectiveFrom }
        : null,
      registry,
    })
    : null;

  const costByIngredient = {};
  for (const line of selected?.lines || []) {
    costByIngredient[line.ingredientIdentity] = {
      sourceLineCost: line.historicalCostEvidence
        ? { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: null, currency: null }
        : null,
      approvedCurrentCost: line.approvedCost || null,
    };
  }
  const cost = selected
    ? calculateRecipeEvidenceCost({
      lines: selected.lines,
      costByIngredient,
      branchId,
      nestedBlockers: selected.nestedBlockers || [],
    })
    : null;
  const pct = foodCostPercentage({ foodCost: cost?.operationalFoodCost, sellPrice: selected?.sellPrice ?? null });
  const operationalCostLabel = cost?.operationalFoodCost != null && Number.isFinite(cost.operationalFoodCost)
    ? `SAR ${cost.operationalFoodCost.toFixed(2)}`
    : "unavailable";
  const foodCostPctLabel = pct != null && Number.isFinite(pct)
    ? `${pct.toFixed(1)}%`
    : "unavailable";

  return (
    <section aria-label="Recipe version management" data-testid="recipe-version-workspace">
      <h2>Recipe versions</h2>
      <p>Recovered recipes remain unapproved. Historical costs are not approved current costs. Drafts never post consumption.</p>
      <p>{document.counts?.reviewable || 0} reviewable. {document.counts?.blocked || 0} blocked. Verified mappings {Object.keys(mappings).length}.</p>
      {exceptionStatus ? (
        <p data-testid="exception-status">
          Exceptions ({exceptionStatus.workTask}): verified historical {exceptionStatus.verifiedHistorical},
          partial units {exceptionStatus.partialUnits} (not historically verified),
          conversion conflicts {exceptionStatus.conversionConflicts} (still blocked).
        </p>
      ) : null}
      <h3>Reviewable evidence</h3>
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
          <p>Approval status: unapproved. Nested blockers: {selected.nestedBlockers?.length || 0}.</p>
          <table>
            <caption>Lines and mappings</caption>
            <thead>
              <tr>
                <th>Ingredient</th>
                <th>Qty</th>
                <th>Unit</th>
                <th>Mapping</th>
                <th>Cost class</th>
              </tr>
            </thead>
            <tbody>
              {selected.lines.map((line) => {
                const mapped = mappings[line.ingredientIdentity];
                const classified = classifyEvidenceCost({
                  sourceLineCost: line.historicalCostEvidence
                    ? { status: "SOURCE_OBSERVED_NOT_APPROVED_COST", observedIngredientCost: line.observedIngredientCost ?? null }
                    : null,
                  branchId,
                  lineUnit: line.unit ?? null,
                });
                return (
                  <tr key={line.observationKey}>
                    <td>{line.ingredientIdentity}</td>
                    <td>{line.quantity ?? "Missing"}</td>
                    <td>{line.unit ?? "Missing"}</td>
                    <td>{mapped ? `${mapped.humanCode} inactive` : "unresolved"}</td>
                    <td>{classified.class}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>Missing costs: {cost?.missingCosts}. Historical-only lines: {cost?.historicalEstimateOnly ? "yes" : "no"}.</p>
          <p>Operational food cost: {operationalCostLabel} (historical prices are not approved current costs).</p>
          <p>Food cost percentage: {foodCostPctLabel}.</p>
          <p>Audit: recovered evidence remains unapproved; no inventory consumption from this workspace.</p>
          <label>
            Explicit effective date
            <input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} aria-label="Explicit effective date" />
          </label>
          <button type="button" onClick={draftSelected}>Propose draft version</button>
        </article>
      ) : null}
      {message ? <p>{message}</p> : null}
      {draft ? (
        <article>
          <h3>Draft {draft.draftId}</h3>
          <p>Readiness: {draft.readiness}. Blockers: {draft.blockers.join(", ") || "none"}.</p>
          {(draft.errors || []).length > 0 ? (
            <ul aria-label="Draft readiness errors">
              {draft.errors.map((item, position) => (
                <li key={`${item.code}-${item.lineKey || item.ingredientIdentity || position}`}>
                  {item.message} {item.action}
                </li>
              ))}
            </ul>
          ) : null}
          <p>Approval permitted: {String(approval?.permitted)}. Executed: {String(approval?.executed)}. Consumption eligible: {String(approval?.consumptionEligible)}.</p>
          <p>Compare: draft effectiveFrom {draft.effectiveFrom || "unset"} vs recovered evidence (no invented historical date).</p>
        </article>
      ) : null}
    </section>
  );
}

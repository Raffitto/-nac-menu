import React, { useEffect, useState } from "react";
import { fetchInventoryStaffAccess } from "../../lib/inventoryApi";
import { presentRecipeReview } from "./recipeReview";

const REASON_LABELS = {
  missing_unit: "Missing unit",
  conversion_conflict: "Conversion conflict",
  missing_effective_version: "Missing effective version",
  missing_nac_ingredient: "Missing NAC ingredient",
};

function reasonText(reasons = []) {
  return reasons.map((reason) => REASON_LABELS[reason] || reason).join(", ");
}

export default function RecipeReviewWorkspace({ branchId, document = null }) {
  const [access, setAccess] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  useEffect(() => {
    let active = true;
    fetchInventoryStaffAccess()
      .then((result) => {
        if (active) setAccess(result);
      })
      .catch(() => {
        if (active) setAccess({ vaultRole: null, branchIds: [] });
      });
    return () => {
      active = false;
    };
  }, []);

  if (!access) return <p className="inv-empty">Checking manager access.</p>;
  const view = presentRecipeReview({
    document,
    role: access.vaultRole,
    branchIds: access.branchIds || [],
    branchId,
  });
  if (!view.authorized) {
    const message = view.reason === "manager_required"
      ? "Recipe review is limited to managers."
      : "Khobar recipe evidence stays inside the Khobar branch.";
    return <p className="inv-empty">{message}</p>;
  }
  if (!document) {
    return (
      <section aria-label="Recipe evidence review" data-testid="recipe-review-workspace">
        <h2>Recipe evidence review</h2>
        <p>74 Khobar recipes are reviewable evidence and 23 are blocked. Reviewable does not mean approved.</p>
        <p>Line-level recipe evidence stays outside the client bundle until an authorized review service returns it.</p>
      </section>
    );
  }

  const recipes = [...view.reviewable, ...view.blocked];
  const selected = recipes.find((recipe) => recipe.productIdentity === selectedId) || null;
  return (
    <section aria-label="Recipe evidence review" data-testid="recipe-review-workspace">
      <h2>Recipe evidence review</h2>
      <p>Reviewable evidence is not approved. No recipe is active and no inventory consumption is posted.</p>
      <p>{view.reviewable.length} reviewable Khobar recipes. {view.blocked.length} blocked recipes.</p>
      <h3>Reviewable evidence</h3>
      <RecipeList recipes={view.reviewable} selectedId={selectedId} onSelect={setSelectedId} />
      <h3>Blocked recipes</h3>
      <RecipeList recipes={view.blocked} selectedId={selectedId} onSelect={setSelectedId} />
      {selected ? <RecipeDetail recipe={selected} /> : null}
    </section>
  );
}

function RecipeList({ recipes, selectedId, onSelect }) {
  if (recipes.length === 0) return <p className="inv-empty">No recipes in this group.</p>;
  return (
    <ul>
      {recipes.map((recipe) => (
        <li key={recipe.productIdentity}>
          <button type="button" aria-pressed={selectedId === recipe.productIdentity} onClick={() => onSelect(recipe.productIdentity)}>
            {recipe.productName || recipe.productIdentity}
          </button>
          <span>unapproved</span>
          <span>{reasonText(recipe.blockingReasons)}</span>
        </li>
      ))}
    </ul>
  );
}

function RecipeDetail({ recipe }) {
  return (
    <article aria-label={`${recipe.productName || "Recipe"} evidence`}>
      <h3>{recipe.productName}</h3>
      <p>Product {recipe.productIdentity}. Recipe {recipe.recipeIdentity}. Approval status: unapproved.</p>
      <table>
        <caption>Recovered recipe lines</caption>
        <thead>
          <tr>
            <th>Ingredient</th>
            <th>Quantity</th>
            <th>Unit</th>
            <th>Unit provenance</th>
            <th>Conversion</th>
            <th>Cost evidence</th>
            <th>Mapping</th>
          </tr>
        </thead>
        <tbody>
          {recipe.lines.map((line) => (
            <tr key={line.observationKey}>
              <td>{line.ingredientIdentity}</td>
              <td>{line.quantity ?? "Missing"}</td>
              <td>{line.unit ?? "Missing"}</td>
              <td>{line.unitProvenance ? `${line.unitProvenance.sourceFile} row ${line.unitProvenance.sourceRow}` : "Missing"}</td>
              <td>{line.conversionStatus}{line.conversionProvenance ? `, ${line.conversionProvenance}` : ""}</td>
              <td>{line.historicalCostEvidence} observed, none approved</td>
              <td>{line.mappingStatus}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {recipe.nestedBlockers.length > 0 ? (
        <p>Nested blockers: {recipe.nestedBlockers.map((blocker) => `${blocker.parentIdentity} ${REASON_LABELS[blocker.reason]}`).join("; ")}</p>
      ) : null}
    </article>
  );
}

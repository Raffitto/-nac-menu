import React, { useEffect, useMemo, useRef, useState } from "react";
import { ACTIVATION_DECISION, PURCHASE_EVIDENCE_CLASS, RECIPE_VERSION_CLASS } from "./truth/readinessContracts";
import { fetchInventoryReadinessAudit } from "../lib/inventoryReadinessApi";
import { canViewInventoryTruthDiagnostics } from "../lib/inventoryTruthApi";
import { inventoryWorkspaceScopeKey, validInventoryPeriod } from "./inventoryWorkspaceScope";
import "./inventoryTruthWorkspace.css";

function pct(covered, total) {
  if (!total) return "Unavailable";
  return `${((Number(covered) / Number(total)) * 100).toFixed(2)}%`;
}

export default function InventoryReadinessPanel(props) {
  if (!canViewInventoryTruthDiagnostics({ access: props.access, rbacProfile: props.rbacProfile })) return null;
  return <ScopedInventoryReadiness key={inventoryWorkspaceScopeKey(props)} {...props} />;
}

function ScopedInventoryReadiness({
  branchId,
  periodStart,
  periodEnd,
  access = null,
  rbacProfile = null,
}) {
  const validPeriod = validInventoryPeriod(periodStart, periodEnd);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [recipeFilter, setRecipeFilter] = useState("all");
  const [costFilter, setCostFilter] = useState("all");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [costSearch, setCostSearch] = useState("");
  const [recipeLimit, setRecipeLimit] = useState(40);
  const [costLimit, setCostLimit] = useState(40);

  const recipeRows = useMemo(() => {
    const rows = [...(audit?.recipes?.rows || [])]
      .sort((left, right) => Number(right.soldQuantity || 0) - Number(left.soldQuantity || 0));
    const matches = rows.filter(row => [row.soldDisplayName, row.recipeName, row.reason, row.class].filter(Boolean).join(" ").toLowerCase().includes(recipeSearch.trim().toLowerCase()));
    if (recipeFilter === "all") return matches;
    if (recipeFilter === "SAFE_TO_ACTIVATE") {
      return matches.filter((row) => row.decision === ACTIVATION_DECISION.SAFE_TO_ACTIVATE);
    }
    if (recipeFilter === "REVIEW_REQUIRED") {
      return matches.filter((row) => row.decision === ACTIVATION_DECISION.REVIEW_REQUIRED);
    }
    return matches.filter((row) => row.class === recipeFilter);
  }, [audit, recipeFilter, recipeSearch]);

  const costRows = useMemo(() => {
    const rows = [...(audit?.costs?.rows || [])].sort((left, right) => (
      Number(right.theoreticalQuantity || 0) - Number(left.theoreticalQuantity || 0)
      || Number(right.recoverable) - Number(left.recoverable)
    ));
    const matches = rows.filter(row => [row.name, row.class, row.reason].filter(Boolean).join(" ").toLowerCase().includes(costSearch.trim().toLowerCase()));
    if (costFilter === "all") return matches;
    return matches.filter((row) => row.class === costFilter);
  }, [audit, costFilter, costSearch]);

  const runScan = async () => {
    if (!validPeriod || loading) return;
    const request = ++generation.current;
    setLoading(true);
    setError("");
    setAudit(null);
    try {
      const result = await fetchInventoryReadinessAudit({
        branchId,
        periodStart,
        periodEnd,
        access,
        rbacProfile,
      });
      if (request === generation.current) setAudit(result);
    } catch (err) {
      if (request !== generation.current) return;
      setError(err?.message || "Readiness scan unavailable");
      setAudit(null);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  };

  return (
    <section className="inv-readiness" data-testid="inventory-readiness-panel">
      <h3>Recovery worklist</h3>
      <p className="inv-muted">
        Find which recipes, mappings and purchase evidence need attention. This is a read-only diagnostic; candidates are not approvals or live cost changes.
      </p>
      <p className="inv-muted">
        Period {periodStart || "—"} – {periodEnd || "—"} · Branch {branchId || "network"} · Actual UNAVAILABLE · Variance not computable
      </p>
      <button type="button" className="inv-button" onClick={runScan} disabled={loading || !validPeriod}>
        {loading ? "Scanning…" : "Scan inventory readiness"}
      </button>
      {!validPeriod ? <p className="inv-muted">Choose a valid period before scanning.</p> : null}
      {loading ? <p className="inv-truth-state" role="status">Scanning this branch and date range…</p> : null}
      {error ? <p className="inv-error" role="alert">{error}</p> : null}
      {!audit && !loading && !error && validPeriod ? <p className="inv-muted" data-testid="inventory-readiness-idle">Not scanned for this branch and period.</p> : null}
      {audit ? (
        <>
          <div className="inv-readiness-metrics">
            <div><small>Blocked recipe identities</small><strong>{audit.recipes.blocked}</strong></div>
            <div><small>Structural candidates · not activated</small><strong>{audit.recipes.safeToActivate}</strong></div>
            <div><small>Require recipe review</small><strong>{audit.recipes.reviewRequired}</strong></div>
            <div><small>Recoverable purchase evidence · not written</small><strong>{audit.costs.recoverable}</strong></div>
          </div>
          <div className="inv-truth-state" role="status" data-testid="inventory-readiness-result">Scan complete · source branch {audit.branchId || branchId || "network"} · requested {periodStart} – {periodEnd} · available {audit.salesCoverage?.availableStart || "unverified"} – {audit.salesCoverage?.availableEnd || "unverified"}. {audit.salesSource === "none" ? "No usable sales item source; sales counts below are not verified totals." : "Counts describe only the evidence returned, not approved recipes or costs."}</div>
          <details className="inv-readiness-source-details"><summary>Detailed source counts and lifecycle</summary>
          <p className="inv-muted" data-testid="inventory-readiness-recipe-counts">
            Blocked recipes {audit.recipes.blocked}
            {" · "}Safe {audit.recipes.safeToActivate}
            {" · "}Review {audit.recipes.reviewRequired}
            {" · "}Broken {audit.recipes.broken}
            {" · "}Mapping missing {audit.recipes.mappingMissing}
            {" · "}True missing {audit.recipes.trueMissing}
            {" · "}Source confirmed {audit.recipes.sourceClassCounts?.SOURCE_CONFIRMED_CURRENT || 0}
            {" · "}Source diffs {audit.recipes.sourceClassCounts?.SOURCE_CONFIRMED_WITH_DIFFERENCES || 0}
            {" · "}No source {audit.recipes.sourceClassCounts?.NO_SOURCE_EVIDENCE || 0}
          </p>
          <p className="inv-muted" data-testid="inventory-readiness-sales-counts">
            Covered now {audit.sales.coveredToday}
            {" · "}If safe activated {audit.sales.coveredIfSafeActivated}
            {" · "}{pct(audit.sales.coveredIfSafeActivated, (audit.sales.coveredToday || 0) + (audit.sales.uncoveredToday || 0))}
            {" · "}Name-only {audit.sales.nameOnly}
            {" · "}Deterministic maps {audit.proposedIdentityRepairs.length}
            {" · "}Source {audit.salesSource || "unavailable"}
          </p>
          <p className="inv-muted" data-testid="inventory-readiness-cost-counts">
            Active ingredients {audit.costs.activeIngredients}
            {" · "}Any evidence {audit.costs.withAnyEvidence}
            {" · "}Complete {audit.costs.classCounts?.[PURCHASE_EVIDENCE_CLASS.PURCHASE_EVIDENCE_COMPLETE] || 0}
            {" · "}State only {audit.costs.classCounts?.[PURCHASE_EVIDENCE_CLASS.PURCHASE_COST_STATE_ONLY] || 0}
            {" · "}Unmapped invoice lines {audit.costs.unmappedInvoiceLines}
            {" · "}Recoverable {audit.costs.recoverable}
            {" · "}No source {audit.costs.classCounts?.[PURCHASE_EVIDENCE_CLASS.NO_PURCHASE_SOURCE] || 0}
          </p>
          <p className="inv-muted">{audit.lifecycle.gap}</p>
          </details>

          <section className="inv-truth-surface" aria-label="Recipe recovery">
          <h3>Recipe recovery</h3>
          <div className="inv-readiness-filters">
          <label><span>Search recipes</span><input type="search" value={recipeSearch} onChange={e => {setRecipeSearch(e.target.value);setRecipeLimit(40);}} placeholder="Name or issue" /></label>
          <label>
            <span>Recipe filter</span>
            <select value={recipeFilter} onChange={(event) => {setRecipeFilter(event.target.value);setRecipeLimit(40);}}>
              <option value="SAFE_TO_ACTIVATE">Structural candidates</option>
              <option value="REVIEW_REQUIRED">Review required</option>
              <option value={RECIPE_VERSION_CLASS.BROKEN_RECIPE}>Broken</option>
              <option value={RECIPE_VERSION_CLASS.MENU_MAPPING_MISSING}>Mapping missing</option>
              <option value={RECIPE_VERSION_CLASS.TRUE_RECIPE_MISSING}>True missing</option>
              <option value="all">All blocked</option>
            </select>
          </label>
          </div>
          <p className="inv-muted">Showing {Math.min(recipeLimit, recipeRows.length)} of {recipeRows.length} matching blocked identities</p>
          <ul className="inv-readiness-list" data-testid="inventory-readiness-recipe-list">
            {recipeRows.slice(0, recipeLimit).map((row) => (
              <li key={row.recipeId}>
                <strong>{row.soldDisplayName || row.recipeName}</strong>
                <span className="inv-muted">Sold rows quantity {row.soldQuantity ?? "Unavailable"}{row.netSales != null ? ` · Net SAR ${row.netSales}` : ""} · {row.recipeName} · {row.candidate ? `v${row.candidate.versionNumber} ${row.candidate.status}` : "No version"}</span>
                <span>{row.decision?.replaceAll("_", " ")}{row.sourceClass ? ` · ${row.sourceClass.replaceAll("_"," ")}` : ""}</span>
                <span className="inv-muted">{row.reason}</span>
              </li>
            ))}
          </ul>
          {!recipeRows.length ? <p className="inv-muted">No blocked identities match this filter.</p> : null}
          {recipeLimit < recipeRows.length ? <button className="inv-button inv-button--ghost" type="button" onClick={() => setRecipeLimit(value => value+40)}>Show more recipes</button> : null}
          </section>

          <section className="inv-truth-surface" aria-label="Purchase evidence recovery">
          <h3>Purchase evidence recovery</h3>
          <div className="inv-readiness-filters">
          <label><span>Search ingredients</span><input type="search" value={costSearch} onChange={e => {setCostSearch(e.target.value);setCostLimit(40);}} placeholder="Ingredient or evidence issue" /></label>
          <label>
            <span>Cost filter</span>
            <select value={costFilter} onChange={(event) => {setCostFilter(event.target.value);setCostLimit(40);}}>
              <option value="all">All active ingredients</option>
              <option value={PURCHASE_EVIDENCE_CLASS.PURCHASE_EVIDENCE_COMPLETE}>Posted receipt / cost history</option>
              <option value={PURCHASE_EVIDENCE_CLASS.PURCHASE_COST_STATE_ONLY}>Purchase-backed state only</option>
              <option value={PURCHASE_EVIDENCE_CLASS.PURCHASE_EVIDENCE_UNMAPPED}>Unmapped purchase evidence</option>
              <option value={PURCHASE_EVIDENCE_CLASS.SUPPLIER_ITEM_UNLINKED}>Missing supplier mapping</option>
              <option value={PURCHASE_EVIDENCE_CLASS.PRICE_WITHOUT_USABLE_UNIT}>Missing pack conversion</option>
              <option value={PURCHASE_EVIDENCE_CLASS.NO_PURCHASE_SOURCE}>No purchase evidence</option>
              <option value={PURCHASE_EVIDENCE_CLASS.OCR_ONLY}>OCR only</option>
            </select>
          </label>
          </div>
          <p className="inv-muted">Showing {Math.min(costLimit, costRows.length)} of {costRows.length} matching ingredients</p>
          <ul className="inv-readiness-list" data-testid="inventory-readiness-cost-list">
            {costRows.slice(0, costLimit).map((row) => (
              <li key={row.ingredientId}>
                <strong>{row.name}</strong>
                <span>{row.class?.replaceAll("_", " ")}</span>
                <span className="inv-muted">{row.recoverable && row.proposedCost?.value != null ? `Proposed evidence SAR ${row.proposedCost.value} / ${row.proposedCost.unit || "unknown unit"} · not written` : row.reason}</span>
                {row.proposedCost?.sourceDate || row.evidenceDate ? <span className="inv-muted">Evidence date {(row.proposedCost?.sourceDate || row.evidenceDate).slice(0,10)}</span> : null}
              </li>
            ))}
          </ul>
          {!costRows.length ? <p className="inv-muted">No ingredients match this evidence filter.</p> : null}
          {costLimit < costRows.length ? <button className="inv-button inv-button--ghost" type="button" onClick={() => setCostLimit(value => value+40)}>Show more ingredients</button> : null}
          </section>
        </>
      ) : null}
    </section>
  );
}

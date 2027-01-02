import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nacPreviousBusinessWeekRange, riyadhIsoDate } from "../intelligence/askNac/shared/nacBusinessWeek";
import { fetchInventoryStaffAccess } from "../lib/inventoryApi";
import {
  buildInventoryTruthResult,
  clampInventoryTruthBranch,
  fetchInventoryTruthFoundation,
  fetchInventoryTruthSales,
} from "../lib/inventoryTruthApi";
import InventoryReadinessPanel from "./InventoryReadinessPanel";
import { exploreIngredient, traceIngredientQuantity } from "./truth";
import { inventoryWorkspaceScopeKey, validInventoryPeriod } from "./inventoryWorkspaceScope";
import "./inventoryTruthWorkspace.css";

function pct(value) {
  if (value == null || !Number.isFinite(Number(value))) return "Unavailable";
  return `${Math.round(Number(value) * 100)}%`;
}

function money(value) {
  if (value == null || value === "" || typeof value === "boolean" || typeof value === "object") return "Unavailable";
  const raw = String(value).trim();
  if (!raw) return "Unavailable";
  const amount = Number(raw);
  if (!Number.isFinite(amount)) return "Unavailable";
  return `SAR ${raw}`;
}

function ReadinessGrid({ readiness }) {
  const rows = [
    ["Recipe coverage", readiness?.recipeCoverage],
    ["Ingredient identity", readiness?.ingredientIdentityHealth],
    ["UOM health", readiness?.uomHealth],
    ["Cost coverage", readiness?.costCoverage],
    ["Theoretical consumption", readiness?.theoreticalConsumptionReadiness],
    ["Actual consumption", readiness?.actualConsumptionReadiness],
    ["Variance", readiness?.varianceReadiness],
  ];
  return (
    <dl className="inv-truth-readiness" data-testid="inventory-truth-readiness">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd data-status={value || "UNAVAILABLE"}>{value?.toLowerCase().replaceAll("_", " ") || "Unavailable"}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function InventoryTruthView(props) {
  return <InventoryTruthWorkspace key={inventoryWorkspaceScopeKey({ ...props, access: props.access })} {...props} />;
}

function InventoryTruthWorkspace({
  branchId,
  access: accessProp = null,
  rbacProfile = null,
  embedded = false,
  scopeIdentity = null,
}) {
  const priorWeek = useMemo(() => nacPreviousBusinessWeekRange(riyadhIsoDate()), []);
  const [periodStart, setPeriodStart] = useState(priorWeek.startDate);
  const [periodEnd, setPeriodEnd] = useState(priorWeek.endDate);
  const [foundation, setFoundation] = useState(null);
  const [engine, setEngine] = useState(null);
  const [access, setAccess] = useState(accessProp);
  const [loading, setLoading] = useState(true);
  const [calculation, setCalculation] = useState({ status: "idle", sales: null, error: "" });
  const calculationGeneration = useRef(0);
  const foundationGeneration = useRef(0);
  const [visibleIngredients, setVisibleIngredients] = useState(80);
  const validPeriod = validInventoryPeriod(periodStart, periodEnd);
  const computing = calculation.status === "loading";
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const loadFoundation = useCallback(async () => {
    const generation = ++foundationGeneration.current;
    calculationGeneration.current++;
    setCalculation({ status: "idle", sales: null, error: "" });
    setLoading(true);
    setError("");
    setFoundation(null);
    setEngine(null);
    setSelectedId("");
    setQuery("");
    setVisibleIngredients(80);
    try {
      const staffAccess = accessProp || await fetchInventoryStaffAccess();
      if (generation !== foundationGeneration.current) return;
      const actualBranch = clampInventoryTruthBranch({ requestedBranch: branchId, access: staffAccess, rbacProfile });
      const network = rbacProfile?.allBranches || ["ceo", "super_admin", "ops_manager"].includes(staffAccess?.vaultRole);
      if (!actualBranch && !network) throw new Error("No authorized inventory branch is assigned.");
      setAccess(staffAccess);
      const payload = await fetchInventoryTruthFoundation({ branchId: actualBranch, access: staffAccess, rbacProfile });
      if (generation !== foundationGeneration.current) return;
      setFoundation(payload);
      setEngine(buildInventoryTruthResult(payload));
    } catch (err) {
      if (generation !== foundationGeneration.current) return;
      setError(err?.message || "Inventory Truth source unavailable");
      setFoundation(null);
      setEngine(null);
    } finally {
      if (generation === foundationGeneration.current) setLoading(false);
    }
  }, [branchId, accessProp, rbacProfile]);

  useEffect(() => {
    loadFoundation();
    return () => { foundationGeneration.current++; calculationGeneration.current++; };
  }, [loadFoundation]);

  const changePeriod = (setter, value) => {
    calculationGeneration.current++;
    setter(value);
    setCalculation({ status: "idle", sales: null, error: "" });
    if (foundation) setEngine(buildInventoryTruthResult(foundation));
  };

  const computeTheoretical = async () => {
    if (!foundation || !validPeriod || computing) return;
    const generation = ++calculationGeneration.current;
    setCalculation({ status: "loading", sales: null, error: "" });
    setEngine(buildInventoryTruthResult(foundation));
    try {
      const sales = await fetchInventoryTruthSales({
        branchId: foundation.branchId,
        periodStart,
        periodEnd,
        access,
        rbacProfile,
      });
      if (generation !== calculationGeneration.current) return;
      setEngine(buildInventoryTruthResult(foundation, sales));
      setCalculation({ status: "ready", sales, error: "" });
    } catch (err) {
      if (generation !== calculationGeneration.current) return;
      setCalculation({ status: "error", sales: null, error: err?.message || "Sales source unavailable" });
    }
  };

  const identities = engine?.identity?.identities || [];
  const filtered = identities.filter((row) => {
    if (!query.trim()) return true;
    return `${row.displayName} ${row.sku || ""}`.toLowerCase().includes(query.trim().toLowerCase());
  });
  const selected = selectedId
    ? exploreIngredient(selectedId, {
      theoretical: engine?.theoretical,
      identities: engine?.identity,
      graph: engine?.graph,
    })
    : null;
  const latestPurchaseDate = (engine?.costs || []).filter(row => row.value != null && row.effectiveDate).map(row => row.effectiveDate).sort().at(-1);
  const selectedCost = engine?.costs?.find((row) => row.ingredientId === selectedId) || selected?.cost || null;
  const selectedTrace = selectedId && engine ? traceIngredientQuantity(selectedId, engine) : null;

  return (
    <section className={`inv-truth${embedded ? " inv-truth--embedded" : ""}`} data-testid="inventory-truth-view">
      <div className="inv-summary">
        <div>
          <p className="inv-kicker">Inventory Truth Engine</p>
          <h2>What should have been consumed</h2>
          <p>
            Theoretical consumption from mapped sales × recipe graph. Missing cost, stock, or UOM stays
            unavailable — never zero.
          </p>
        </div>
      </div>

      {loading ? <p className="inv-empty">Loading inventory foundation…</p> : null}
      {error ? <div className="inv-truth-state"><p className="inv-error" role="alert">{error}</p><button className="inv-button inv-button--ghost" type="button" onClick={loadFoundation}>Retry inventory source</button></div> : null}

      {engine ? (
        <>
          <div className="inv-truth-source-header"><span className="inv-truth-chip">Loaded branch: {foundation.branchId || "Network"}</span><span className="inv-muted">Read-only foundation · current purchase evidence, not historical period cost</span></div>
          {branchId && foundation.branchId !== branchId ? <p role="status" className="inv-truth-state">Your access is scoped to {foundation.branchId || "network"}; data for {branchId} is not shown.</p> : null}
          <ReadinessGrid readiness={engine.readiness} />
          <p className="inv-muted" data-testid="inventory-truth-actual">
            Actual consumption: {engine.actual.actualCoverageStatus}
            {engine.actual.note ? ` — ${engine.actual.note}` : ""}
          </p>
          <p className="inv-muted" data-testid="inventory-truth-cost">
            Costed ingredients: {engine.costSummary.valid}
            {" · "}
            Actionable missing: {engine.costSummary.actionableMissing}
            {" · "}
            OCR placeholders: {engine.costSummary.ocrPlaceholders}
            {" · "}
            Purchase-backed coverage {pct(engine.costSummary.coveragePct)}
            {" · "}Newest cost evidence {latestPurchaseDate?.slice(0,10) || "Unavailable"}
          </p>
          <p className="inv-muted">
            Recipe graph issues: {engine.graph.issues.length}
            {" · "}
            UOM convertible {engine.uom.convertible}
            {" · "}
            UOM blocked {engine.uom.blocked}
          </p>

          <section className="inv-truth-surface" aria-label="Sales period analysis">
          <h3>Sales period analysis</h3>
          <div className="inv-truth-period">
            <label>
              <span>From</span>
              <input type="date" value={periodStart} onChange={(event) => changePeriod(setPeriodStart, event.target.value)} />
            </label>
            <label>
              <span>To</span>
              <input type="date" value={periodEnd} onChange={(event) => changePeriod(setPeriodEnd, event.target.value)} />
            </label>
            <button type="button" className="inv-button" onClick={computeTheoretical} disabled={computing || !validPeriod}>
              {computing ? "Calculating…" : "Calculate theoretical"}
            </button>
          </div>

          {!validPeriod ? <p className="inv-error" role="alert">Choose a valid date range; From cannot be after To.</p> : null}
          {calculation.status === "error" ? <p className="inv-error" role="alert">{calculation.error}</p> : null}
          {calculation.status === "loading" ? <p className="inv-truth-state" role="status">Reading sales and recipe evidence for this period…</p> : null}
          {calculation.status === "ready" && engine.theoretical.coverage.soldItemRows > 0 ? (
            <div className="inv-truth-period-result" data-testid="inventory-truth-sales-coverage">
              <dl className="inv-truth-period-metrics">
                <div><dt>Sold item rows</dt><dd>{engine.theoretical.coverage.soldItemRows}</dd></div>
                <div><dt>Recipe covered</dt><dd>{engine.theoretical.coverage.recipeCoveredSoldRows}</dd><small>{pct(engine.theoretical.coverage.recipeCoveragePct)} coverage</small></div>
                <div><dt>Uncovered / partial</dt><dd>{engine.theoretical.coverage.recipeUncoveredSoldRows} / {engine.theoretical.coverage.recipePartialSoldRows || 0}</dd></div>
                <div><dt>Cost of calculated subset</dt><dd>{money(engine.foodCost.calculatedTheoreticalFoodCost)}</dd><small>{engine.foodCost.uncostedIngredientCount} uncosted ingredients</small></div>
              </dl>
              <div className="inv-truth-result-source inv-muted">
                <span>Source <strong>{engine.theoretical.source || "unavailable"}</strong></span>
                <span>Requested <strong>{calculation.sales?.requestedStart || periodStart} – {calculation.sales?.requestedEnd || periodEnd}</strong></span>
                <span>Read window <strong>{engine.theoretical.salesCoverage?.availableStart || engine.period.start || "—"} – {engine.theoretical.salesCoverage?.availableEnd || engine.period.end || "—"}</strong></span>
                <span>Published through <strong>{calculation.sales?.publishedThrough || "unverified"}</strong></span>
              </div>
            </div>
          ) : calculation.status === "ready" ? (
            <div className="inv-truth-state" data-testid="inventory-truth-sales-empty">
              <strong>{calculation.sales?.used === "canonical_commerce" && calculation.sales?.commerceStatus === "EMPTY" && calculation.sales?.commerceComplete !== false ? "No eligible sales rows returned" : "No usable sales rows for this period"}</strong>
              <p>Read completed; this is not verified zero restaurant sales. {calculation.sales?.used === "none" ? "No usable item source was found." : "Coverage and recipe costs remain unavailable without eligible sales rows."}</p>
            </div>
          ) : calculation.status === "idle" ? (
            <p className="inv-muted" data-testid="inventory-truth-sales-idle">Theoretical sales coverage is not calculated until a period is run.</p>
          ) : null}
          {calculation.status === "ready" && (calculation.sales?.commerceComplete === false || calculation.sales?.coverage?.missingDates?.length > 0 || calculation.sales?.used === "foodics_sales_items") ? (
            <p className="inv-truth-state" role="status">Partial or fallback sales evidence. Treat calculated quantities as the available portion, not complete restaurant consumption.</p>
          ) : null}
          </section>

          <section className="inv-truth-surface inv-truth-explorer">
            <h3>Ingredient explorer</h3>
            <label>
              <span>Search ingredient or SKU</span>
              <input
                type="search"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setVisibleIngredients(80); }}
                placeholder="Search honey, Maldon, steak…"
              />
            </label>
            <p className="inv-muted">Showing {Math.min(visibleIngredients, filtered.length)} of {filtered.length} matching ingredients</p>
            <ul className="inv-truth-list" data-testid="inventory-truth-ingredient-list">
              {filtered.slice(0, visibleIngredients).map((row) => (
                <li key={row.canonicalIngredientId}>
                  <button
                    type="button"
                    className={selectedId === row.canonicalIngredientId ? "inv-tab inv-tab--active" : "inv-tab"}
                    onClick={() => setSelectedId(row.canonicalIngredientId)}
                  >
                    {row.displayName}
                  </button>
                </li>
              ))}
            </ul>
            {!filtered.length ? <p className="inv-muted">No ingredients match this search.</p> : null}
            {visibleIngredients < filtered.length ? <button type="button" className="inv-button inv-button--ghost" onClick={() => setVisibleIngredients(value => value + 80)}>Show more ingredients</button> : null}
          </section>

          {selected ? (
            <section className="inv-truth-surface inv-truth-detail" data-testid="inventory-truth-explorer">
              <h3>{selected.identity?.displayName || "Ingredient"}</h3>
              <dl className="inv-truth-dl">
                <div><dt>Canonical ID</dt><dd>{selected.identity?.canonicalIngredientId || "Unavailable"}</dd></div>
                <div><dt>SKU</dt><dd>{selected.identity?.sku || "Not known"}</dd></div>
                <div><dt>Base UOM</dt><dd>{selected.identity?.baseUom || "Unavailable"}</dd></div>
                <div><dt>Cost</dt><dd>{money(selectedCost?.value)} ({selectedCost?.coverageStatus?.replaceAll("_"," ").toLowerCase() || "unknown"})</dd></div>
                <div><dt>Cost source</dt><dd>{selectedCost?.source || "Unavailable"}</dd></div>
                <div><dt>Last purchase evidence</dt><dd>{selectedCost?.effectiveDate?.slice(0,10) || "Unavailable"}</dd></div>
                <div><dt>Theoretical</dt><dd>{selected.theoreticalConsumption ?? "Unavailable"} {selected.identity?.baseUom || ""}</dd></div>
                <div><dt>Actual</dt><dd>Unavailable</dd></div>
                <div><dt>Variance</dt><dd>Not computable</dd></div>
              </dl>
              <p className="inv-muted">Recipes: {(selected.recipes || []).map((row) => row.recipeName || row.displayName).join(", ") || "None in loaded graph"}</p>
              <p className="inv-muted">Menu drivers: {(selected.menuItems || []).map((row) => `${row.displayName} × ${row.soldQuantity}`).join(", ") || "No sales period calculated"}</p>
              {selectedTrace?.traces?.length ? (
                <div className="inv-truth-trace"><h4>Calculation trail</h4><ol data-testid="inventory-truth-trace">
                  {selectedTrace.traces.map((trace, index) => (
                    <li key={`${trace.soldMenuItemId}-${index}`}>
                      {trace.soldMenuItemName} sold {trace.soldQuantity}
                      {" → "}
                      {(trace.path || []).map((step) => `${step.recipeName} (${step.lineQuantity} ${step.unit})`).join(" → ")}
                      {" → "}
                      {trace.contributionBaseQty} {trace.baseUom}
                    </li>
                  ))}
                </ol></div>
              ) : (
                <p className="inv-muted">No theoretical trace for this period.</p>
              )}
            </section>
          ) : null}

          <InventoryReadinessPanel
            branchId={foundation.branchId}
            scopeIdentity={scopeIdentity}
            periodStart={periodStart}
            periodEnd={periodEnd}
            access={access}
            rbacProfile={rbacProfile}
          />
        </>
      ) : null}
    </section>
  );
}

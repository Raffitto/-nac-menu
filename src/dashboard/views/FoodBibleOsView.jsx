import React, { useMemo, useState } from "react";
import { usePlatformFilters } from "../context/PlatformFiltersContext";
import { useRbac } from "../context/RbacContext";
import { allowedBranchIds } from "../config/rbac";
import { branchDashboardName } from "../config/branchDisplayConfig";
import { normalizeBranchId } from "../utils/branchIdentity";
import {canProfileReadBranch} from "../../lib/rbacIntelligenceScope";
import FoodBibleView from "../../inventory/FoodBibleView";
import DrinkBibleView from "../../inventory/DrinkBibleView";
import "../../inventory/invoice-intake.css";
import "../styles/food-bible-os.css";
import "../../inventory/foodBibleEditorUx.css";

function resolveFoodBibleBranch(profile, requested) {
  const allowed = allowedBranchIds(profile);
  const requestedId = normalizeBranchId(requested);
  if (requestedId && allowed.includes(requestedId)) return requestedId;
  return allowed[0] || null;
}

function initialBibleTab() {
  if (typeof window === "undefined") return "food";
  return new URLSearchParams(window.location.search).get("bible") === "drinks" ? "drinks" : "food";
}

export default function FoodBibleOsView() {
  const rbac = useRbac();
  const filters = usePlatformFilters();
  const allowed = allowedBranchIds(rbac.profile);
  const [requestedBranch, setBranchId] = useState(() => resolveFoodBibleBranch(rbac.profile, filters.branch));
  const branchId = resolveFoodBibleBranch(rbac.profile, requestedBranch);
  const [bibleTab, setBibleTab] = useState(initialBibleTab);

  const options = useMemo(
    () => allowed.map((id) => ({
      id,
      label: branchDashboardName(id),
    })),
    [allowed],
  );

  const switchBible = (next) => {
    setBibleTab(next);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (next === "drinks") params.set("bible", "drinks");
      else params.delete("bible");
      window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}`);
    }
  };

  const [trainingMode, setTrainingMode] = useState(false);
  const drinks = bibleTab === "drinks";
  const enablePrint = typeof window !== "undefined"
    && (typeof rbac.canAccessNav !== "function" || rbac.canAccessNav("food-bible"))
    && canProfileReadBranch(rbac.profile, branchId);

  return (
    <section className="nacos-food-bible" data-testid="nacos-food-bible">
      <header className="nacos-food-bible-header">
        <div>
          <p className="nac-platform-kicker">NAC Hospitality OS</p>
          <h1>{drinks ? "Drink Bible" : "Food Bible"}</h1>
          <p className="nac-platform-sub">{drinks ? "NAC drink standards, prep recipes and source-review status. Anything unresolved is visibly flagged in red." : "Recipe catalogue for the live menu. Document preparation, quantities and allergens."}</p>
        </div>
        {!drinks ? (
          <label className="nacos-food-bible-branch">
            <span>Branch</span>
            <select
              aria-label="Food Bible branch"
              data-testid="nacos-food-bible-branch"
              value={branchId || ""}
              disabled={!branchId}
              onChange={(event) => setBranchId(event.target.value)}
            >
              {options.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.label}</option>
              ))}
            </select>
          </label>
        ) : null}
      </header>
      <div className="nacos-bible-controls">
        <div className="nacos-bible-tabs" role="tablist" aria-label="Recipe bibles">
          <button type="button" role="tab" aria-selected={!drinks} onClick={() => switchBible("food")}>Food Bible</button>
          <button type="button" role="tab" aria-selected={drinks} onClick={() => switchBible("drinks")}>Drink Bible</button>
        </div>
        <button
          type="button"
          className={"nac-ent-btn" + (trainingMode ? "" : " nac-ent-btn--secondary")}
          onClick={() => setTrainingMode((value) => !value)}
          data-testid="food-bible-training-toggle"
        >
          {trainingMode ? "Hide training guidance" : "Staff training & print"}
        </button>
      </div>
      {trainingMode ? (
        <p className="nac-ent-muted" data-testid="food-bible-training-note">
          Open a recipe card for quantities, allergens and preparation notes. Print or download documented recipe cards from the catalogue.
        </p>
      ) : null}
      {drinks ? (
        <DrinkBibleView enablePrint={enablePrint} />
      ) : branchId ? (
        <FoodBibleView
          branchId={branchId}
          scopeIdentity={rbac.session?.user?.id || rbac.profile?.email || null}
          rbacProfile={rbac.profile}
          enablePrint={enablePrint}
          onOpenIngredients={() => {
            window.location.assign(`/inventory?branch=${encodeURIComponent(branchId)}&view=ingredients`);
          }}
        />
      ) : <p className="nac-ent-muted" role="status">No authorized branch is assigned for the Food Bible.</p>}
    </section>
  );
}

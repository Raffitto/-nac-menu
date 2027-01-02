import "../staff.css";
import React, { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import NacAnalyticsSignIn from "../dashboard/components/NacAnalyticsSignIn";
import { usePlatformSession } from "../dashboard/hooks/usePlatformSession";
import { supabase } from "../lib/supabase";
import { fetchInventoryStaffAccess } from "../lib/inventoryApi";
import InvoiceIntakeView from "./InvoiceIntakeView";
import ManagerReceivingView from "./ManagerReceivingView";
import IngredientMasterView from "./IngredientMasterView";
import FoodBibleView from "./FoodBibleView";
import InventoryTruthView from "./InventoryTruthView";
import RecipeReviewWorkspace from "./review/RecipeReviewWorkspace";
import IngredientVerificationWorkspace from "./review/IngredientVerificationWorkspace";
import RecipeVersionWorkspace from "./review/RecipeVersionWorkspace";
import {
  authorizedInventoryBranches,
  INVENTORY_TABS,
  inventoryBranchFromLocation,
  inventoryTabFromLocation,
  syncInventoryLocation,
} from "./inventoryShared";
import "./invoice-intake.css";
import "./foodBibleEditorUx.css";
import "../dashboard/theme/enterpriseDesignSystem.css";
import NacActionPresenter from "../dashboard/components/NacActionPresenter";

export default function InventoryApp({ embedded = false }) {
  const { session, checked, issue } = usePlatformSession();
  const activeTab = inventoryTabFromLocation();

  if (!checked || !session) {
    return (
      <>
      <NacAnalyticsSignIn
        checking={!checked}
        kicker="NAC Inventory"
        title={
          activeTab === "ingredients"
            ? "Ingredient master"
            : activeTab === "food-bible"
              ? "Food Bible"
              : activeTab === "truth"
                ? "Inventory Truth"
                : "Invoice intake"
        }
        subtitle="Authorized purchasing, inventory, and operations team members"
        sessionIssue={issue}
      />
      {!embedded ? <NacActionPresenter /> : null}
      </>
    );
  }

  return <InventoryAuthenticated key={session?.user?.id || session?.user?.email || "session"} embedded={embedded} session={session} />;
}

function InventoryAuthenticated({ embedded, session }) {
  const [requestedBranch, setBranchId] = useState(inventoryBranchFromLocation);
  const [activeTab, setActiveTab] = useState(inventoryTabFromLocation);
  const [access, setAccess] = useState(null);
  const [accessError, setAccessError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setAccess(null);
    setAccessError("");
    fetchInventoryStaffAccess().then(result => {
      if (current) setAccess(result || {});
    }).catch(error => {
      if (current) setAccessError(error?.message || "Inventory branch access is unavailable.");
    });
    return () => { current = false; };
  }, [attempt]);
  const authorized = authorizedInventoryBranches(access);
  const branchId = authorized.some(branch => branch.id === requestedBranch)
    ? requestedBranch : authorized.find(branch => branch.id === access?.primaryBranchId)?.id || authorized[0]?.id || null;
  useEffect(() => {
    if (embedded || !branchId) return;
    syncInventoryLocation({ branchId, activeTab });
  }, [branchId, activeTab, embedded]);

  return (
    <>
    <main className="inv-page">
      <header className="inv-header">
        <div>
          <p className="inv-kicker">NAC Hospitality OS</p>
          <h1>Inventory</h1>
          <p>Review supplier invoices, manage ingredients, document the Food Bible, and inspect inventory truth for this branch. Live stock remains inactive and read-only; VERIFY test rows stay excluded from KPIs.</p>
          <p className="nac-ent-banner" data-testid="inventory-truth-banner">
            Verified invoices, counts, and movements stay separate from theoretical consumption. Live stock deductions are inactive / off.
          </p>
          <nav className="inv-tabs" aria-label="Inventory sections">
            {INVENTORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`inv-tab${activeTab === tab.id ? " inv-tab--active" : ""}`}
                aria-current={activeTab === tab.id ? "page" : undefined}
                data-testid={`inventory-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="inv-header-actions">
          <label>
            <span>Branch</span>
            <select
              value={branchId || ""}
              disabled={!branchId}
              aria-label="Inventory branch"
              onChange={(event) => setBranchId(event.target.value)}
            >
              {!branchId ? <option value="">No authorized branch</option> : null}
              {authorized.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.label}</option>
              ))}
            </select>
          </label>
          <button className="inv-button inv-button--ghost" type="button" onClick={() => supabase?.auth.signOut()}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </header>

      {!access && !accessError ? <p className="inv-empty" role="status">Checking inventory branch access…</p> : null}
      {accessError ? <div className="inv-truth-state"><p className="inv-error" role="alert">{accessError}</p><button type="button" className="inv-button inv-button--ghost" onClick={() => setAttempt(value=>value+1)}>Retry branch access</button></div> : null}
      {access && !branchId ? <p className="inv-empty" role="status">No authorized inventory branch is assigned.</p> : null}
      {branchId ? (activeTab === "invoices" ? (
        <InvoiceIntakeView embedded branchId={branchId} setBranchId={setBranchId} />
      ) : activeTab === "receiving" ? (
        <ManagerReceivingView branchId={branchId} />
      ) : activeTab === "ingredients" ? (
        <IngredientMasterView branchId={branchId} />
      ) : activeTab === "truth" ? (
        <InventoryTruthView branchId={branchId} access={access} scopeIdentity={session?.user?.id || session?.user?.email || null} />
      ) : activeTab === "recipe-review" ? (
        <RecipeReviewWorkspace branchId={branchId} />
      ) : activeTab === "ingredient-verification" ? (
        <IngredientVerificationWorkspace branchId={branchId} />
      ) : activeTab === "recipe-versions" ? (
        <RecipeVersionWorkspace branchId={branchId} />
      ) : (
        <FoodBibleView
          branchId={branchId}
          scopeIdentity={session?.user?.id || null}
          onOpenIngredients={() => setActiveTab("ingredients")}
        />
      )) : null}
    </main>
    {!embedded ? <NacActionPresenter /> : null}
    </>
  );
}

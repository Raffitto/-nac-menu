import React, { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import NacAnalyticsSignIn from "../dashboard/components/NacAnalyticsSignIn";
import { usePlatformSession } from "../dashboard/hooks/usePlatformSession";
import { supabase } from "../lib/supabase";
import InvoiceIntakeView from "./InvoiceIntakeView";
import ManagerReceivingView from "./ManagerReceivingView";
import IngredientMasterView from "./IngredientMasterView";
import FoodBibleView from "./FoodBibleView";
import InventoryTruthView from "./InventoryTruthView";
import RecipeReviewWorkspace from "./review/RecipeReviewWorkspace";
import IngredientVerificationWorkspace from "./review/IngredientVerificationWorkspace";
import RecipeVersionWorkspace from "./review/RecipeVersionWorkspace";
import { fetchInventoryStaffAccess } from "../lib/inventoryApi";
import {
  INVENTORY_BRANCHES,
  INVENTORY_TABS,
  inventoryBranchFromLocation,
  inventoryTabFromLocation,
  syncInventoryLocation,
} from "./inventoryShared";
import "./invoice-intake.css";
import "./foodBibleEditorUx.css";
import NacActionPresenter from "../dashboard/components/NacActionPresenter";

export default function InventoryApp({ embedded = false }) {
  const { session, checked, issue } = usePlatformSession();
  const [branchId, setBranchId] = useState(inventoryBranchFromLocation);
  const [activeTab, setActiveTab] = useState(inventoryTabFromLocation);
  const [staffAccess, setStaffAccess] = useState(null);

  useEffect(() => {
    if (activeTab !== "ingredient-verification" && activeTab !== "recipe-versions") return undefined;
    let active = true;
    fetchInventoryStaffAccess()
      .then((result) => {
        if (active) setStaffAccess(result);
      })
      .catch(() => {
        if (active) setStaffAccess({ vaultRole: null, branchIds: [] });
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  useEffect(() => {
    if (embedded) return;
    syncInventoryLocation({ branchId, activeTab });
  }, [branchId, activeTab, embedded]);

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

  return (
    <>
    <main className="inv-page">
      <header className="inv-header">
        <div>
          <p className="inv-kicker">NAC Hospitality OS</p>
          <h1>Inventory</h1>
          <p>Review supplier invoices, manage ingredients, document the Food Bible, and inspect inventory truth for this branch.</p>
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
              value={branchId}
              aria-label="Inventory branch"
              onChange={(event) => setBranchId(event.target.value)}
            >
              {INVENTORY_BRANCHES.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.label}</option>
              ))}
            </select>
          </label>
          <button className="inv-button inv-button--ghost" type="button" onClick={() => supabase?.auth.signOut()}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </header>

      {activeTab === "invoices" ? (
        <InvoiceIntakeView embedded branchId={branchId} setBranchId={setBranchId} />
      ) : activeTab === "receiving" ? (
        <ManagerReceivingView branchId={branchId} />
      ) : activeTab === "ingredients" ? (
        <IngredientMasterView branchId={branchId} />
      ) : activeTab === "truth" ? (
        <InventoryTruthView branchId={branchId} />
      ) : activeTab === "recipe-review" ? (
        <RecipeReviewWorkspace branchId={branchId} />
      ) : activeTab === "ingredient-verification" ? (
        <IngredientVerificationWorkspace
          branchId={branchId}
          role={staffAccess?.vaultRole}
          branchIds={staffAccess?.branchIds || []}
        />
      ) : activeTab === "recipe-versions" ? (
        <RecipeVersionWorkspace
          branchId={branchId}
          role={staffAccess?.vaultRole}
          branchIds={staffAccess?.branchIds || []}
        />
      ) : (
        <FoodBibleView
          branchId={branchId}
          onOpenIngredients={() => setActiveTab("ingredients")}
        />
      )}
    </main>
    {!embedded ? <NacActionPresenter /> : null}
    </>
  );
}

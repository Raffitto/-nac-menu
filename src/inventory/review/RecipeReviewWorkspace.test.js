import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import RecipeReviewWorkspace from "./RecipeReviewWorkspace";
import { fetchInventoryStaffAccess } from "../../lib/inventoryApi";
import reviewDocument from "./khobarRecipeReview.json";

jest.mock("../../lib/inventoryApi", () => ({
  fetchInventoryStaffAccess: jest.fn(),
}));

const document = {
  counts: { reviewable: 1, blocked: 1 },
  reviewable: [{
    productIdentity: "foodics_product:ready",
    productName: "Olives",
    recipeIdentity: "foodics_product:ready",
    approvalStatus: "unapproved",
    reviewable: true,
    blockingReasons: ["missing_effective_version", "missing_nac_ingredient"],
    nestedBlockers: [],
    lines: [{
      observationKey: "line-1",
      ingredientIdentity: "foodics_inventory_item:olive",
      quantity: 70,
      unit: "Gm",
      unitProvenance: { sourceFile: "sources/oct18.csv", sourceRow: 2 },
      conversionStatus: "DERIVABLE",
      conversionProvenance: "compatible factor",
      historicalCostEvidence: 1,
      mappingStatus: "unresolved",
    }],
  }],
  blocked: [{
    productIdentity: "foodics_product:blocked",
    productName: "Eggs",
    recipeIdentity: "foodics_product:blocked",
    approvalStatus: "unapproved",
    reviewable: false,
    blockingReasons: ["missing_unit", "missing_effective_version", "missing_nac_ingredient"],
    nestedBlockers: [],
    lines: [],
  }],
};

test("a Khobar manager can inspect evidence without an approval action", async () => {
  fetchInventoryStaffAccess.mockResolvedValue({ vaultRole: "branch_manager", branchIds: ["khobar"] });
  render(<RecipeReviewWorkspace branchId="khobar" document={document} />);
  expect(await screen.findByText("1 reviewable Khobar recipes. 1 blocked recipes.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Olives" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Eggs" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /approve/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Olives" }));
  expect(screen.getByText("foodics_inventory_item:olive")).toBeInTheDocument();
  expect(screen.getByText(/Approval status: unapproved/)).toBeInTheDocument();
});

test("a Riyadh manager does not receive the Khobar evidence", async () => {
  fetchInventoryStaffAccess.mockResolvedValue({ vaultRole: "branch_gm", branchIds: ["riyadh"] });
  render(<RecipeReviewWorkspace branchId="khobar" document={document} />);
  expect(await screen.findByText("Khobar recipe evidence stays inside the Khobar branch.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Olives" })).not.toBeInTheDocument();
});

test("the workspace renders the server review and does not send a role", async () => {
  const loadReview = jest.fn(async () => ({ ok: true, document }));
  render(<RecipeReviewWorkspace branchId="riyadh" loadReview={loadReview} />);
  expect(await screen.findByRole("button", { name: "Olives" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Eggs" })).toBeInTheDocument();
  expect(screen.getByText("Missing unit, Missing effective version, Missing NAC ingredient")).toBeInTheDocument();
  expect(loadReview).toHaveBeenCalledWith();
});

test("the review service can refuse a waiter", async () => {
  const loadReview = jest.fn(async () => ({ ok: false, reason: "manager_required" }));
  render(<RecipeReviewWorkspace branchId="khobar" loadReview={loadReview} />);
  expect(await screen.findByText("Recipe review is limited to managers.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Olives" })).not.toBeInTheDocument();
});

test("the recovered Khobar index stays review-only", () => {
  expect(reviewDocument.counts).toEqual({ catalogueRecipes: 97, reviewable: 74, blocked: 23 });
  expect(reviewDocument.approvedForConsumption).toBe(false);
  expect(reviewDocument.reviewable.every((recipe) => recipe.approvalStatus === "unapproved" && recipe.operational === false)).toBe(true);
  expect(reviewDocument.blocked.every((recipe) => recipe.blockingReasons.includes("missing_unit") || recipe.blockingReasons.includes("conversion_conflict"))).toBe(true);
});

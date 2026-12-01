import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RecipeVersionWorkspace from "./RecipeVersionWorkspace";

const reviewable = {
  productIdentity: "foodics_product:aff",
  recipeIdentity: "foodics_product:aff",
  productName: "Affogato",
  reviewable: true,
  approvalStatus: "unapproved",
  nestedBlockers: [],
  blockingReasons: ["missing_effective_version", "missing_nac_ingredient"],
  lines: [{
    observationKey: "l1",
    ingredientIdentity: "foodics_inventory_item:ice",
    quantity: 1,
    unit: "Pc",
    unitStatus: "DERIVABLE",
    conversionStatus: "DERIVABLE",
    mappingStatus: "unresolved",
    historicalCostEvidence: 1,
  }],
};

test("draft creation stays unapproved and never posts consumption", async () => {
  render(
    <RecipeVersionWorkspace
      loadReview={async () => ({
        ok: true,
        document: {
          counts: { reviewable: 1, blocked: 0 },
          reviewable: [reviewable],
          blocked: [],
        },
      })}
      loadMappings={async () => ({
        ok: true,
        rows: [{
          identity: "foodics_inventory_item:ice",
          id: "uuid-ice",
          humanCode: "NAC-I-0009",
        }],
      })}
    />,
  );
  expect(await screen.findByText("Affogato")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Affogato" }));
  fireEvent.change(screen.getByLabelText(/Explicit effective date/), { target: { value: "2026-12-02" } });
  fireEvent.click(screen.getByRole("button", { name: "Propose draft version" }));
  await waitFor(() => expect(screen.getByText(/Consumption eligible: false/)).toBeInTheDocument());
  expect(screen.getByText(/Approval permitted: false|Executed: false/)).toBeInTheDocument();
});

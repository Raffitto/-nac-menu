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
        exceptionStatus: {
          workTask: "NAC-RECIPE-EVIDENCE-003",
          verifiedHistorical: 1,
          partialUnits: 161,
          conversionConflicts: 17,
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
      persistDraft={async () => ({
        ok: true,
        draft: {
          draftId: "draft:test",
          readiness: "ready_for_explicit_approval",
          blockers: [],
          effectiveFrom: "2026-12-02",
          active: false,
          lines: reviewable.lines.map((line) => ({
            ...line,
            mappingStatus: "verified",
            nacIngredientId: "uuid-ice",
          })),
        },
        approval: { permitted: false, executed: false, consumptionEligible: false },
      })}
    />,
  );
  expect(await screen.findByText("Affogato")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Affogato" }));
  fireEvent.change(screen.getByLabelText(/Explicit effective date/), { target: { value: "2026-12-02" } });
  fireEvent.click(screen.getByRole("button", { name: "Propose draft version" }));
  await waitFor(() => expect(screen.getByText(/Consumption eligible: false/)).toBeInTheDocument());
  expect(screen.getByText(/Approval permitted: false|Executed: false/)).toBeInTheDocument();
  expect(screen.getByText(/Operational food cost: unavailable/)).toBeInTheDocument();
  expect(screen.getByText(/Food cost percentage: unavailable/)).toBeInTheDocument();
  expect(screen.getByText(/historical_source_observed_unpriced/)).toBeInTheDocument();
});

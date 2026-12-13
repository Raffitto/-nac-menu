import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import IngredientVerificationWorkspace from "./IngredientVerificationWorkspace";

test("loads proposals from the authenticated API and verifies without approving activation", async () => {
  const loadProposals = jest.fn(async () => ({
    ok: true,
    counts: { proposed: 917, ambiguous: 10, verified: 0, rejected: 0 },
    rows: [{
      proposalId: "proposal:foodics_inventory_item:1",
      identity: "foodics_inventory_item:1",
      name: "Coffee Beans",
      usageCount: 12,
      confidence: "high",
      ambiguousSku: false,
    }],
    audit: [],
  }));
  const decideProposal = jest.fn(async () => ({
    ok: true,
    record: { humanCode: "NAC-I-0001", active: false },
  }));
  render(<IngredientVerificationWorkspace loadProposals={loadProposals} decideProposal={decideProposal} />);
  expect(await screen.findByText(/Proposed 917/)).toBeInTheDocument();
  expect(screen.getByText("Coffee Beans")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Verify identity" }));
  await waitFor(() => expect(decideProposal).toHaveBeenCalledWith({
    action: "verify",
    proposalId: "proposal:foodics_inventory_item:1",
    confirmAmbiguous: false,
  }));
});

test("unauthorized API responses stay empty", async () => {
  render(<IngredientVerificationWorkspace loadProposals={async () => ({ ok: false, reason: "manager_required" })} />);
  expect(await screen.findByText("Ingredient verification is limited to managers.")).toBeInTheDocument();
});

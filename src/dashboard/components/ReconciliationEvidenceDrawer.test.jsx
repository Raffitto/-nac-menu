import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ReconciliationEvidenceDrawer from "./ReconciliationEvidenceDrawer";

test("renders nothing when closed", () => {
  render(<ReconciliationEvidenceDrawer open={false} onClose={() => {}} />);
  expect(screen.queryByTestId("reconciliation-evidence-drawer")).not.toBeInTheDocument();
});

test("displays governance flags, switches across all 5 evidence tabs, and closes on button or Escape", () => {
  const onClose = jest.fn();
  render(<ReconciliationEvidenceDrawer open={true} onClose={onClose} />);

  expect(screen.getByTestId("reconciliation-evidence-drawer")).toBeInTheDocument();
  expect(screen.getByText(/REVIEW ONLY/)).toBeInTheDocument();
  expect(screen.getByText("Truffle Burger")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Sea Bass Exception" }));
  expect(screen.getByText(/Sea Bass Creole/)).toBeInTheDocument();
  expect(screen.getByText(/sk-0880/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "7 January Cards" }));
  expect(screen.getByText("Baked Butternut Squash")).toBeInTheDocument();
  expect(screen.getByText(/Bercher Muesli PB&J/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Cheesecake Recovery" }));
  expect(screen.getByText(/Burnt Vanilla Cheesecake/)).toBeInTheDocument();
  expect(screen.getByText(/c358211fbaa5c29879d1a3762b05ea4973684191baa11b7a59e2b8483dfc7f5d/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Preserved Blockers" }));
  expect(screen.getByText("1,138")).toBeInTheDocument();
  expect(screen.getByText("30")).toBeInTheDocument();

  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Close reconciliation evidence" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

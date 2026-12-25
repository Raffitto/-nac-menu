import React, { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import PresentationTourPanel from "./PresentationTourPanel";

function Harness({ canAccessNav = () => true, onJump }) {
  const [step, setStep] = useState(0);
  return (
    <PresentationTourPanel
      stepIndex={step}
      onSelectStep={setStep}
      onJumpToView={onJump}
      canAccessNav={canAccessNav}
    />
  );
}

test("walks through all 8 presentation stops and invokes module jump callbacks", () => {
  const jumped = [];
  render(<Harness onJump={(view, stop) => jumped.push({ view, id: stop.id })} />);

  expect(screen.getByText("Stop 1 of 8")).toBeInTheDocument();
  const floorLink = screen.getByRole("link", { name: "Open Staff Floor Demo" });
  expect(floorLink).toHaveAttribute("href", "/?view=restaurant&demo=1");

  fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
  expect(screen.getByText("Stop 2 of 8")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Menu & QR" }));
  expect(jumped[0]).toEqual({ view: "menu", id: "menu" });

  fireEvent.click(screen.getByRole("button", { name: /Ask NAC/ }));
  expect(screen.getByText("Stop 8 of 8")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Ask NAC" }));
  expect(jumped[1]).toEqual({ view: "intelligence", id: "intelligence" });
});

test("renders all 3 demo-vs-release readiness tiers with verified 25 Dec 2026 Foodics numbers", () => {
  render(<Harness onJump={() => {}} />);
  expect(screen.getByText("Release-Ready / Existing Live-Protected")).toBeInTheDocument();
  expect(screen.getByText("Isolated Demo / Rehearsal Mode")).toBeInTheDocument();
  expect(screen.getByText("Gated Pending Source Reconciliation")).toBeInTheDocument();
  expect(screen.getByText(/1,699 inventory items, 719 products, 465 cross-type SKU collisions/)).toBeInTheDocument();
});

test("compact presentation bar navigates stops and returns to tour overview", () => {
  const selected = [];
  const jumped = [];
  let returned = false;
  render(
    <PresentationTourPanel
      compact
      stepIndex={2}
      onSelectStep={(i) => selected.push(i)}
      onJumpToView={(view) => jumped.push(view)}
      canAccessNav={() => true}
      onReturnOverview={() => { returned = true; }}
    />
  );
  expect(screen.getByText("Stop 3 / 8")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
  expect(selected).toEqual([3]);
  expect(jumped).toEqual(["reports"]);
  fireEvent.click(screen.getByRole("button", { name: "Tour overview" }));
  expect(returned).toBe(true);
});

test("keeps reconciliation evidence drawer closed by default and opens on demand", () => {
  render(<Harness onJump={() => {}} />);
  expect(screen.queryByTestId("reconciliation-evidence-drawer")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Inspect Reconciliation Evidence" }));
  expect(screen.getByTestId("reconciliation-evidence-drawer")).toBeInTheDocument();
  expect(screen.getByText("Truffle Burger")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close reconciliation evidence" }));
  expect(screen.queryByTestId("reconciliation-evidence-drawer")).not.toBeInTheDocument();
});

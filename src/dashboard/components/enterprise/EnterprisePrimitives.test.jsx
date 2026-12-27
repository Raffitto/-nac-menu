import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import EnterpriseKpiCard from "./EnterpriseKpiCard";
import EnterpriseDrawer from "./EnterpriseDrawer";
import EnterpriseStatusPill from "./EnterpriseStatusPill";
import MobileAdminNav from "../MobileAdminNav";

describe("enterprise primitives", () => {
  test("KPI cards keep unavailable distinct from verified zero", () => {
    const { rerender } = render(<EnterpriseKpiCard label="Sales" value={null} available={false} />);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    rerender(<EnterpriseKpiCard label="Sales" value={0} />);
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getByText("Verified zero")).toBeInTheDocument();
  });

  test("drawer and status pill open on demand", () => {
    const onClose = jest.fn();
    render(
      <>
        <EnterpriseStatusPill label="Up to Date" onClick={() => {}} />
        <EnterpriseDrawer open title="Data & Source Health" onClose={onClose}>
          Evidence
        </EnterpriseDrawer>
      </>,
    );
    expect(screen.getByTestId("source-health-pill")).toHaveTextContent("Up to Date");
    expect(screen.getByTestId("enterprise-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Data & Source Health" }));
    expect(onClose).toHaveBeenCalled();
  });

  test("mobile nav only shows permitted primary destinations", () => {
    const onChange = jest.fn();
    render(
      <MobileAdminNav
        activeView="overview"
        onChange={onChange}
        canAccessNav={(id) => id !== "finance"}
      />,
    );
    expect(screen.getByTestId("mobile-admin-nav")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finance" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ask NAC" }));
    expect(onChange).toHaveBeenCalledWith("intelligence");
  });
});

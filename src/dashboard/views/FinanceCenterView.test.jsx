import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import FinanceCenterView from "./FinanceCenterView";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "../services/weeklyReportingService";
import { PERMISSIONS } from "../config/rbac";

let mockProfile = { authenticated: true, email: "manager@example.invalid", allBranches: true, branchIds: ["khobar", "hettin"], permissions: [PERMISSIONS.VIEW_REPORTS, PERMISSIONS.EXPORT_DATA] };
let mockLatestRequest;
jest.mock("../context/RbacContext", () => ({ useRbac: () => ({ profile: mockProfile }) }));
jest.mock("../hooks/useWeeklyReporting", () => ({
  __esModule: true,
  default: ({branchId,weekEnding}) => {
    mockLatestRequest = {branchId,weekEnding};
    return {snapshot: mockSnapshot(branchId,weekEnding), loading:false, error:null, reload:jest.fn()};
  },
}));
jest.mock("../print/PrintPreview", () => function MockPrint({job}) {
  return <div data-testid="finance-print">{job.title}</div>;
});

function mockSnapshot(branchId,weekEnding) {
  const base = buildWeeklySnapshotFromSources({branchId,weekEnding,sources:{orders:eachIsoDateInclusive("2026-12-01", "2026-12-26").map((date)=>({branch_id:branchId,source:"foodics",source_order_id:date,source_revision:"1",business_date:date,net_sales:115,covers:2,status:"completed"}))}});
  return base;
}

test("finance presents scoped revenue, selects a Saturday, and closes a prior branch print", () => {
  const {rerender} = render(<FinanceCenterView branchId="khobar"/>);
  fireEvent.change(screen.getByTestId("finance-week-ending"), {target:{value:"2026-12-23"}});
  expect(mockLatestRequest).toEqual({branchId:"khobar",weekEnding:"2026-12-26"});
  expect(screen.getByTestId("finance-revenue-week")).toHaveTextContent("700");
  expect(screen.getByTestId("finance-revenue-mtd")).toHaveTextContent("2,600");
  expect(screen.getByTestId("finance-revenue-ytd")).toHaveTextContent("Unavailable");
  expect(screen.getByTestId("finance-pnl-details")).not.toHaveAttribute("open");
  expect(screen.getByTestId("finance-exceptions")).not.toHaveAttribute("open");
  expect(screen.getByTestId("finance-reconciliation-summary")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Print / PDF P&L"}));
  expect(screen.getByTestId("finance-print")).toBeInTheDocument();
  rerender(<FinanceCenterView branchId="hettin"/>);
  expect(screen.queryByTestId("finance-print")).not.toBeInTheDocument();
  expect(screen.getByText("P&L draft · Khobar template")).toBeInTheDocument();
});

import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import FinanceCenterView from "./FinanceCenterView";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "../services/weeklyReportingService";
import { PERMISSIONS } from "../config/rbac";

let mockProfile = { authenticated: true, email: "manager@example.invalid", allBranches: true, branchIds: ["khobar", "hettin"], permissions: [PERMISSIONS.VIEW_REPORTS, PERMISSIONS.EXPORT_DATA] };
let mockLatestRequest;
let mockMode = "ready";
const mockReload = jest.fn();
jest.mock("../context/RbacContext", () => ({ useRbac: () => ({ profile: mockProfile }) }));
jest.mock("../hooks/useWeeklyReporting", () => ({
  __esModule: true,
  default: ({branchId,weekEnding}) => {
    mockLatestRequest = {branchId,weekEnding};
    if (mockMode === "loading") return {snapshot:null,loading:true,error:null,reload:mockReload};
    const snapshot={...mockSnapshot(branchId,weekEnding)};
    if(mockMode === "pending") snapshot.pendingSources=true;
    if(mockMode === "audit") snapshot.reconciliation = {...snapshot.reconciliation, rows:[{business_date:weekEnding,audit_note:"Synthetic original audit note preserved",foodics_sales:100,reported_sales:100}]};
    return {snapshot, loading:mockMode === "pending", error:mockMode === "audit" ? "Some sources failed to load." : null, reload:mockReload};
  },
}));
jest.mock("../print/PrintPreview", () => function MockPrint({job}) {
  return <div data-testid="finance-print">{job.title}</div>;
});

function mockSnapshot(branchId,weekEnding) {
  const base = buildWeeklySnapshotFromSources({branchId,weekEnding,sources:{orders:eachIsoDateInclusive("2026-12-01", "2026-12-26").map((date)=>({branch_id:branchId,source:"foodics",source_order_id:date,source_revision:"1",business_date:date,net_sales:115,covers:2,status:"completed"}))}});
  return base;
}

beforeEach(() => { mockMode = "ready"; });

test("finance presents scoped revenue, selects a Saturday, and closes a prior branch print", () => {
  const {rerender} = render(<FinanceCenterView branchId="khobar"/>);
  fireEvent.change(screen.getByTestId("finance-week-ending"), {target:{value:"2026-12-23"}});
  expect(mockLatestRequest).toEqual({branchId:"khobar",weekEnding:"2026-12-26"});
  expect(screen.getByTestId("finance-revenue-week")).toHaveTextContent("700");
  expect(screen.getByTestId("finance-revenue-mtd")).toHaveTextContent("2,600");
  const ytd=screen.getByTestId("finance-revenue-ytd");
  expect(ytd).toHaveTextContent("2,600");
  expect(ytd).toHaveTextContent("covered only");
  expect(within(ytd).getByTestId("data-state-partial")).toBeInTheDocument();
  expect(ytd).toHaveTextContent("26/360 days covered");
  expect(screen.getByTestId("finance-revenue-lyMtd")).toHaveTextContent("Unavailable");
  expect(screen.getByTestId("supplementary-connected-revenue")).not.toHaveAttribute("open");
  expect(screen.getByTestId("finance-pnl-details")).not.toHaveAttribute("open");
  expect(screen.getByTestId("finance-exceptions")).not.toHaveAttribute("open");
  expect(screen.getByTestId("finance-reconciliation-summary")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Print / PDF P&L"}));
  expect(screen.getByTestId("finance-print")).toBeInTheDocument();
  rerender(<FinanceCenterView branchId="hettin"/>);
  expect(screen.queryByTestId("finance-print")).not.toBeInTheDocument();
  expect(screen.getByText("P&L draft · Khobar template")).toBeInTheDocument();
});

test("finance keeps period labels visible during initial and progressive source loading", () => {
  mockMode="loading";
  const {rerender}=render(<FinanceCenterView branchId="khobar"/>);
  expect(screen.getByRole("status",{name:"Loading finance snapshot"})).toHaveTextContent("YTD net sales");
  expect(screen.queryByText("Unavailable")).not.toBeInTheDocument();
  mockMode="pending";
  rerender(<FinanceCenterView branchId="khobar"/>);
  fireEvent.change(screen.getByTestId("finance-week-ending"),{target:{value:"2026-12-26"}});
  expect(screen.getByTestId("finance-revenue-ytd")).toHaveTextContent("Partial");
  expect(screen.getByTestId("finance-revenue-lyMtd")).toHaveTextContent("Loading source");
  expect(screen.queryByRole("button",{name:"Export Excel (.xlsx)"})).not.toBeInTheDocument();
});

test("finance keeps source retry and dated audit notes accessible, collapsed by default", () => {
  mockMode="audit";
  render(<FinanceCenterView branchId="khobar"/>);
  expect(screen.getByRole("alert")).toHaveTextContent("Some sources failed");
  fireEvent.click(screen.getByRole("button",{name:"Retry missing sources"}));
  expect(mockReload).toHaveBeenCalledTimes(1);
  const audit=screen.getByTestId("finance-recon-audit-history");
  expect(audit).not.toHaveAttribute("open");
  expect(audit).toHaveTextContent("1 dated notes");
  expect(audit).toHaveTextContent("Synthetic original audit note preserved");
  expect(screen.getByText(/Reconciliation threshold/)).toBeInTheDocument();
});

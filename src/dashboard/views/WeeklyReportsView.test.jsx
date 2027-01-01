import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WeeklyReportsView from "./WeeklyReportsView";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "../services/weeklyReportingService";
jest.mock("../services/weeklyReportingService", () => {
  const actual=jest.requireActual("../services/weeklyReportingService");
  const reference=new Date("2027-01-02T01:00:00+03:00");
  return {...actual,latestCompletedWeekEnding:()=>actual.latestCompletedWeekEnding(reference),defaultDepartmentWeek:()=>actual.defaultDepartmentWeek(reference)};
});
jest.mock("../services/v3WastageWorkbookParser", () => {
  const actual = jest.requireActual("../services/v3WastageWorkbookParser");
  return {
    ...actual,
    parseV3WastageWorkbook: async () => ({
      ok: true,
      records: [
        { date: "2026-12-21", item: "Tomato", qty: 12, unit: "gram", department: "BOH", type: "Waste", sheetKey: "boh_raw_waste", movementKind: "waste", sku: "RM-1", unitCost: 0.05, estCost: 0.6 },
      ],
      pendingExcludedCount: 0,
      unverifiedBlankStatusCount: 1,
      exceptions: [],
    }),
  };
});

const mockReload = jest.fn();
let mockSnapshot;

jest.mock("../context/RbacContext", () => ({
  useRbac: () => ({
    profile: { authenticated: true, permissions: ["view:reports", "export:data"], allBranches: true, branchIds: ["khobar", "riyadh"] },
  }),
}));

const mockSnapshotCache = new Map();
jest.mock("../hooks/useWeeklyReporting", () => ({
  __esModule: true,
  default: ({ branchId, weekEnding }) => {
    const key = branchId + "|" + weekEnding;
    if (mockSnapshot && !mockSnapshotCache.has(key)) {
      mockSnapshotCache.set(key, {
        ...mockSnapshot,
        branchId,
        weekEnding,
        weekStart: weekEnding === "2026-12-26" ? "2026-12-20" : mockSnapshot.weekStart,
      });
    }
    return {
      snapshot: mockSnapshot ? mockSnapshotCache.get(key) : null,
      loading: false,
      error: null,
      reload: mockReload,
    };
  },
}));

jest.mock("../print/PrintPreview", () => function MockPreview() { return null; });

function snapshotFor(branchId = "khobar", weekEnding = "2026-12-26") {
  return buildWeeklySnapshotFromSources({
    branchId,
    weekEnding,
    sources: {
      orders: eachIsoDateInclusive(weekEnding === "2026-12-26" ? "2026-12-20" : "2026-12-13", weekEnding).map((date) => ({
        source: "foodics",
        source_order_id: date,
        source_revision: "1",
        business_date: date,
        covers: 2,
        net_sales: 115,
        discount: 0,
        status: "completed",
      })),
      movements: [],
      recipes: [],
      ingredients: [],
    },
  });
}

describe("WeeklyReportsView v3 binding", () => {
  beforeEach(() => {
    mockSnapshotCache.clear();
    mockSnapshot = snapshotFor();
  });

  test("defaults departmental BOH and Bar dates to Sunday-Saturday", () => {
    render(<WeeklyReportsView />);
    expect(screen.getByTestId("dept-start-date")).toHaveValue("2026-12-20");
    expect(screen.getByTestId("dept-end-date")).toHaveValue("2026-12-26");
    expect(screen.getByText(/Departmental BOH and Bar workbooks default to the same Sunday–Saturday range/)).toBeInTheDocument();
    expect(screen.getByTestId("generate-both-workbooks")).toBeDisabled();
  });

  test("loads a synced wastage_v3 dataset without requiring a manual upload", async () => {
    mockSnapshot = {
      ...snapshotFor(),
      v3Wastage: {
        ok: true,
        records: [
          { date: "2026-12-21", item: "Tomato", qty: 12, unit: "gram", department: "BOH", type: "Waste", sheetKey: "boh_raw_waste", movementKind: "waste", sku: "RM-1", unitCost: 0.05, estCost: 0.6 },
        ],
        pendingExcludedCount: 0,
        unverifiedBlankStatusCount: 0,
        exceptions: [],
      },
    };
    render(<WeeklyReportsView />);
    await waitFor(() => expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("khobar"));
    expect(screen.getByText(/latest synced wastage_v3 dataset/)).toBeInTheDocument();
    expect(screen.getByText(/Mapped V3 entry date through 2026-12-21/)).toBeInTheDocument();
    expect(screen.getByTestId("generate-both-workbooks")).toBeEnabled();
    fireEvent.change(screen.getByTestId("dept-end-date"), {target:{value:"2026-12-27"}});
    expect(screen.getByTestId("generate-both-workbooks")).toBeDisabled();
    expect(screen.getByText(/Choose 1–7 consecutive dates/)).toBeInTheDocument();
    expect(screen.queryByTestId("v3-binding-status")).not.toBeInTheDocument();
    expect(screen.queryByText(/Mapped V3 entry date through/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("dept-end-date"), {target:{value:"2026-12-26"}});
    expect(screen.getByTestId("generate-both-workbooks")).toBeEnabled();
    fireEvent.change(screen.getByTestId("dept-start-date"), {target:{value:"2026-12-22"}});
    await waitFor(()=>expect(screen.getByTestId("generate-both-workbooks")).toBeDisabled());
  });

  test("changing branch or departmental range rebinds or clears the loaded workbook", async () => {
    render(<WeeklyReportsView />);
    const file = new File(["v3"], "v3.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    fireEvent.click(screen.getByTestId("open-v3-fallback"));
    fireEvent.change(screen.getByTestId("v3-wastage-workbook-input"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("khobar"));

    fireEvent.change(screen.getByTestId("dept-start-date"), { target: { value: "2026-12-21" } });
    fireEvent.change(screen.getByTestId("dept-end-date"), { target: { value: "2026-12-26" } });
    await waitFor(() => expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("2026-12-21–2026-12-26"));

    fireEvent.change(screen.getByTestId("weekly-branch-select"), { target: { value: "riyadh" } });
    await waitFor(() => expect(screen.queryByTestId("v3-binding-status")).not.toBeInTheDocument());
    expect(screen.getByTestId("generate-both-workbooks")).toBeInTheDocument();
    expect(screen.getByTestId("generate-executive-weekly")).toBeInTheDocument();
    expect(screen.queryByTestId("data-source-coverage")).not.toBeInTheDocument();
  });
});


test("progressive snapshot shows revenue while preventing incomplete report exports", () => {
  mockSnapshotCache.clear();
  mockSnapshot={...snapshotFor(),pendingSources:true};
  render(<WeeklyReportsView />);
  expect(screen.getByText(/Current revenue evidence loaded/)).toBeInTheDocument();
  expect(screen.queryByTestId("generate-executive-weekly")).not.toBeInTheDocument();
  expect(screen.queryByTestId("generate-both-workbooks")).not.toBeInTheDocument();
});

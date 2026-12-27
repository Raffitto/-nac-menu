import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WeeklyReportsView from "./WeeklyReportsView";
import { buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "../services/weeklyReportingService";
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
jest.mock("../components/DataSourceCoverageSummary", () => function MockCoverage() {
  return <div data-testid="data-source-coverage">coverage</div>;
});
jest.mock("../components/DriveReconnectButton", () => function MockDrive() {
  return <button type="button">Reconnect Google Drive</button>;
});
jest.mock("../hooks/useDriveSyncState", () => ({
  useDriveSyncState: () => ({ syncState: { label: "Connected", reason: null } }),
}));
jest.mock("../hooks/useOperationalCoverage", () => ({
  useOperationalCoverage: () => ({ coverage: { sources: [], summary: { fresh: 0, stale: 0, unreconciled: 0, unavailable: 0 } }, loading: false }),
}));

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
  });

  test("changing branch or departmental range rebinds or clears the loaded workbook", async () => {
    render(<WeeklyReportsView />);
    const file = new File(["v3"], "v3.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    fireEvent.change(screen.getByTestId("v3-wastage-workbook-input"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("khobar"));

    fireEvent.change(screen.getByTestId("dept-start-date"), { target: { value: "2026-12-21" } });
    fireEvent.change(screen.getByTestId("dept-end-date"), { target: { value: "2026-12-26" } });
    await waitFor(() => expect(screen.getByTestId("v3-binding-status")).toHaveTextContent("2026-12-21–2026-12-26"));

    fireEvent.change(screen.getByTestId("weekly-branch-select"), { target: { value: "riyadh" } });
    await waitFor(() => expect(screen.queryByTestId("v3-binding-status")).not.toBeInTheDocument());
    expect(screen.getByTestId("generate-both-workbooks")).toBeInTheDocument();
  });
});

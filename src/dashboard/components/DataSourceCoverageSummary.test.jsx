import React from "react";
import { render, screen } from "@testing-library/react";
import DataSourceCoverageSummary from "./DataSourceCoverageSummary";

jest.mock("../hooks/useOperationalCoverage", () => ({
  useOperationalCoverage: () => ({
    loading: false,
    error: null,
    coverage: {
      summary: { fresh: 2, stale: 1, unreconciled: 1, unavailable: 3, partial: 0, total: 7 },
      sources: [
        { id: "foodics_sales", domain: "Foodics sales, orders, covers", state: "fresh", label: "Connected & fresh", latestDate: "2026-12-25", coverage: "12 recent orders", note: "Completed orders" },
        { id: "sevenrooms", domain: "SevenRooms reservations and reception", state: "unavailable", label: "Unavailable / action needed", latestDate: "Unavailable", coverage: "Unavailable", note: "No authorized client" },
      ],
    },
  }),
}));

jest.mock("./DriveReconnectButton", () => function MockReconnect() {
  return <button type="button">Reconnect Google Drive</button>;
});

jest.mock("../hooks/useDriveSyncState", () => ({
  useDriveSyncState: () => ({ syncState: { label: "Connected", reason: null } }),
}));

describe("DataSourceCoverageSummary", () => {
  test("shows freshness counts and keeps unavailable sources distinct from zero", () => {
    render(<DataSourceCoverageSummary branchId="khobar" />);
    expect(screen.getByTestId("data-source-coverage")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-summary-counts")).toHaveTextContent("2 fresh");
    expect(screen.getByText("SevenRooms reservations and reception")).toBeInTheDocument();
    expect(screen.getByText("Unavailable / action needed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconnect Google Drive" })).toBeInTheDocument();
  });
});

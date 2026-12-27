import React from "react";
import { render, screen } from "@testing-library/react";
import IntelligenceEvidenceBoard from "./IntelligenceEvidenceBoard";

jest.mock("../hooks/useLiveCommercialData", () => ({
  useLiveCommercialData: () => ({
    loading: false,
    snapshot: {
      menuEngineering: {
        topItems: [
          { label: "truffle burger", classification: "Star", sales: 3200, quantity: 40 },
          { label: "side salad", classification: "Dog", sales: 120, quantity: 4 },
        ],
      },
      creatorSales: { leaders: [{ label: "abu sofian", netSales: 3638 }] },
      googleSnapshots: { rating: 4.6, reviewCount: 210, latestDate: "2026-12-24" },
    },
  }),
}));

jest.mock("./DataSourceCoverageSummary", () => function MockCoverage() {
  return <div data-testid="data-source-coverage">coverage</div>;
});

jest.mock("../hooks/useOperationalCoverage", () => ({
  useOperationalCoverage: () => ({ coverage: { sources: [] }, loading: false }),
}));

describe("IntelligenceEvidenceBoard", () => {
  test("renders evidence-backed winners, staff, and review movement", () => {
    render(<IntelligenceEvidenceBoard branchId="khobar" />);
    expect(screen.getByTestId("intelligence-evidence-board")).toBeInTheDocument();
    expect(screen.getAllByText(/truffle burger/).length).toBeGreaterThan(0);
    expect(screen.getByText(/abu sofian/)).toBeInTheDocument();
    expect(screen.getByText(/Google rating: 4.60/)).toBeInTheDocument();
    expect(screen.getByTestId("data-source-coverage")).toBeInTheDocument();
  });
});

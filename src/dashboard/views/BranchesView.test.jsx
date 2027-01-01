import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import BranchesView from "./BranchesView";
import { fetchReviewEventsSummary, fetchBranchComparisonSafe } from "../../lib/intelligenceQueryApi";

let mockProfile;
let mockRange;
let mockReputation;
const mockFetchCommercial = jest.fn();

jest.mock("../../lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: () => true }));
jest.mock("../../lib/intelligenceQueryApi", () => ({
  fetchReviewEventsSummary: jest.fn(),
  fetchBranchComparisonSafe: jest.fn(),
}));
jest.mock("../context/RbacContext", () => ({ useRbac: () => ({ profile: mockProfile }) }));
jest.mock("../context/PlatformFiltersContext", () => ({
  usePlatformFiltersOptional: () => ({ selectedRange: mockRange }),
}));
jest.mock("../hooks/useBranchReputation", () => ({
  __esModule: true,
  default: () => mockReputation,
}));
jest.mock("../services/branchComparisonService", () => ({
  comparisonBranchIds: (profile) => profile.allBranches ? ["khobar", "riyadh", "jeddah"] : [],
  fetchBranchCommercialComparison: (...args) => mockFetchCommercial(...args),
}));
jest.mock("../components/charts/EnterpriseCharts", () => ({ BranchComparisonChart: () => null }));
jest.mock("../services/liveCommercialDataService", () => ({
  UNAVAILABLE_LABEL: "Unavailable",
  formatSarMetric: (value) => String(value),
  formatCountMetric: (value) => String(value),
}));
jest.mock("framer-motion", () => ({
  motion: { div: ({ children, initial, animate, transition, ...props }) => <div {...props}>{children}</div> },
}));

const networkProfile = {
  authenticated: true, email: "test@nac.test", role: "network_gm", allBranches: true,
};

describe("Branches management data truth", () => {
  beforeEach(() => {
    mockProfile = networkProfile;
    mockRange = "today";
    mockReputation = {
      byBranch: { khobar: { rating: 4.5, totalReviews: 4636, fromSnapshot: true, lastUpdated: "2027-01-01" } },
      loadingByBranch: { khobar: false },
    };
    mockFetchCommercial.mockResolvedValue({ rows: [], reason: "No commercial records" });
    fetchBranchComparisonSafe.mockResolvedValue({ data: [{ branch_id: "khobar", sessions: 4, impressions: 5, opens: 2 }] });
    fetchReviewEventsSummary.mockRejectedValue(new Error("Timeout"));
  });

  test("keeps dated reputation and successful menu metrics when review activity fails", async () => {
    render(<BranchesView />);
    expect(screen.getByText("Stored Google snapshot · 2027-01-01")).toBeInTheDocument();
    expect(screen.getByLabelText("Google rating 4.5")).toBeInTheDocument();
    await screen.findByText("Review activity unavailable");
    expect(screen.getByText("4 menu sessions · 7 events")).toBeInTheDocument();
  });

  test("Today-only fallback cannot masquerade as the requested wider review period", async () => {
    mockRange = "7d";
    fetchReviewEventsSummary.mockResolvedValue({ _partial: true, by_branch: [{ branch_id: "khobar", qr_visits: 99 }] });
    render(<BranchesView />);
    await screen.findByText("Review activity unavailable");
    expect(screen.queryByText("99")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Google rating 4.5")).toBeInTheDocument();
  });

  test("promotes verified checks and net sales but only compares complete branch periods", async () => {
    mockFetchCommercial.mockResolvedValue({ rows: [
      { branchId: "khobar", netSales: 81000, covers: 99, orderCount: 30, avgTicket: 2700, latestDate: "2027-01-01", status: "live", coverage: { available: 7, expected: 7 } },
      { branchId: "riyadh", netSales: 20000, covers: 80, orderCount: 15, avgTicket: 1333.33, latestDate: "2027-01-01", status: "live", coverage: { available: 7, expected: 7 } },
      { branchId: "jeddah", netSales: 99000, covers: 70, orderCount: 10, avgTicket: 9900, latestDate: "2027-01-01", status: "partial", coverage: { available: 1, expected: 7 } },
    ] });
    render(<BranchesView />);
    const khobar = await screen.findByRole("article", { name: "NAC Khobar commercial performance" });
    expect(within(khobar).getByText("Checks")).toBeInTheDocument();
    expect(within(khobar).getByText("30")).toBeInTheDocument();
    expect(within(khobar).getByRole("img", { name: "Net sales 100% of highest complete branch" })).toBeInTheDocument();
    const jeddah = screen.getByRole("article", { name: "NAC Jeddah commercial performance" });
    expect(within(jeddah).getByText("Covered net sales · Ex-VAT")).toBeInTheDocument();
    expect(within(jeddah).queryByRole("img")).not.toBeInTheDocument();
    expect(within(jeddah).getByText("99000")).toBeInTheDocument();
    expect(screen.getByText("2/3 complete")).toBeInTheDocument();
  });

  test("does not rank a single verified branch or invent unavailable checks", async () => {
    mockFetchCommercial.mockResolvedValue({ rows: [
      { branchId: "khobar", netSales: 1000, status: "live" },
      { branchId: "riyadh", netSales: null, status: "unavailable" },
    ] });
    render(<BranchesView />);
    const khobar = await screen.findByRole("article", { name: "NAC Khobar commercial performance" });
    expect(within(khobar).queryByRole("img")).not.toBeInTheDocument();
    expect(within(khobar).getAllByText("Unavailable")).toHaveLength(2);
  });

  test("does not retain a prior network commercial response after a role narrows", async () => {
    mockFetchCommercial.mockResolvedValue({ rows: [{ branchId: "khobar", netSales: 81234, covers: 99, status: "live", orderCount: 31, avgTicket: 2620.45 }] });
    const { rerender } = render(<BranchesView />);
    const commercial = screen.getByTestId("branch-commercial-comparison");
    await waitFor(() => expect(within(commercial).getByText("81234")).toBeInTheDocument());
    mockProfile = { authenticated: true, email: "gm@nac.test", role: "branch_gm", allBranches: false, branchScope: "jeddah" };
    mockFetchCommercial.mockResolvedValue({ rows: [], reason: "Not permitted" });
    rerender(<BranchesView />);
    expect(within(commercial).queryByText("81234")).not.toBeInTheDocument();
    await within(commercial).findByText("Not permitted");
  });
});

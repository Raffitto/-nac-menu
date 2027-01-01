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
    await screen.findByText("Review activity unavailable for the selected period — retry.");
    expect(screen.getByText("4 menu sessions · 7 events")).toBeInTheDocument();
  });

  test("Today-only fallback cannot masquerade as the requested wider review period", async () => {
    mockRange = "week";
    fetchReviewEventsSummary.mockResolvedValue({ _partial: true, by_branch: [{ branch_id: "khobar", qr_visits: 99 }] });
    render(<BranchesView />);
    await screen.findByText("Review activity unavailable for the selected period — retry.");
    expect(screen.queryByText("99")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Google rating 4.5")).toBeInTheDocument();
  });

  test("does not retain a prior network commercial response after a role narrows", async () => {
    mockFetchCommercial.mockResolvedValue({ rows: [{ branchId: "khobar", netSales: 81234, covers: 99 }] });
    const { rerender } = render(<BranchesView />);
    const commercial = screen.getByTestId("branch-commercial-comparison");
    await waitFor(() => expect(within(commercial).getByText("Ex-VAT: 81234")).toBeInTheDocument());
    mockProfile = { authenticated: true, email: "gm@nac.test", role: "branch_gm", allBranches: false, branchScope: "jeddah" };
    mockFetchCommercial.mockResolvedValue({ rows: [], reason: "Not permitted" });
    rerender(<BranchesView />);
    expect(within(commercial).queryByText("Ex-VAT: 81234")).not.toBeInTheDocument();
    await within(commercial).findByText("Not permitted");
  });
});

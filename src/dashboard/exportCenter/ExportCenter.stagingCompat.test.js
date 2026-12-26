import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import ExportCenter from "./ExportCenter";
import { assessExportCoverage } from "./coverage";

jest.mock("../context/RbacContext", () => ({
  useRbac: () => ({
    profile: {
      authenticated: true,
      email: "khobar.manager@nac.sa",
      branchScope: "khobar",
      allBranches: false,
    },
    exportBranchOptions: [{ value: "khobar", label: "NAC Khobar" }],
    hasPermission: () => true,
  }),
}));

jest.mock("../../lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  supabase: {
    rpc: jest.fn(),
    from: jest.fn(),
  },
}));

jest.mock("../../lib/foodicsApi", () => ({
  BATCH_COVERAGE_COLUMNS: "id,period_start,period_end",
  coveringBatchIds: () => [],
  getImportBatchItemCounts: jest.fn().mockResolvedValue({}),
  getImportBatches: jest.fn().mockResolvedValue([]),
  withUsableRowCounts: (batches) => batches,
  createImportBatch: jest.fn(),
  getBatchSalesItems: jest.fn(),
}));

import { supabase } from "../../lib/supabase";

describe("ExportCenter staging compatibility for missing Google Review Tracking RPC", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    if (typeof sessionStorage !== "undefined") sessionStorage.clear();
  });

  test("assessExportCoverage marks Google Review Tracking unavailable cleanly without misleading zeros", () => {
    const cov = assessExportCoverage({
      from: "2026-08-01",
      to: "2026-08-31",
      reviewDates: [],
      reviewUnavailable: true,
      reviewNotice: "Google review tracking coverage is not enabled on this staging schema; report readiness reflects available sources only.",
    });
    expect(cov.reviews.status).toBe("unavailable");
    expect(cov.reviews.unavailable).toBe(true);
    expect(cov.reviews.complete).toBe(false);
    expect(cov.reviews.throughDate).toBeNull();
    expect(cov.reviews.message).toBe("Unavailable: Google Review Tracking");
    expect(cov.reviews.detail).toMatch(/not enabled on this staging schema/i);
  });

  test("ExportCenter renders Unavailable: Google Review Tracking with calm role=status note and no raw error alert on PGRST202", async () => {
    supabase.rpc.mockImplementation(async (fnName) => {
      if (fnName === "get_google_review_tracking_coverage") {
        return {
          data: null,
          error: {
            code: "PGRST202",
            status: 404,
            message: "Could not find the function public.get_google_review_tracking_coverage(p_branch_id, p_end_date, p_start_date) in the schema cache",
          },
        };
      }
      if (fnName === "get_vault_cash_up_range_aggregate") {
        return {
          data: {
            daily_breakdown: [{ date: "2026-08-01" }],
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    render(<ExportCenter />);

    await waitFor(() => {
      expect(screen.getByTestId("export-status-reviews")).toHaveTextContent("Unavailable: Google Review Tracking");
    });

    expect(screen.getByRole("status")).toHaveTextContent(/Google review tracking coverage is not enabled/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Review coverage query failed/i)).not.toBeInTheDocument();
  });
});

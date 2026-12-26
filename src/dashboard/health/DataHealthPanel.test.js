import React from "react";
import { render, screen, waitFor } from "@testing-library/react";

const mockFrom = jest.fn();

jest.mock("../../lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  supabase: {
    from: (...args) => mockFrom(...args),
  },
}));

jest.mock("../../inventory/InventoryReadinessPanel", () => () => (
  <div data-testid="mock-inventory-readiness" />
));

import DataHealthPanel from "./DataHealthPanel";

describe("DataHealthPanel production schema queries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("queries review_date on google_review_tracking_entries and uploaded_at on foodics_import_batches", async () => {
    const calls = [];
    mockFrom.mockImplementation((table) => ({
      select: (columns) => {
        const entry = { table, columns, orderBy: null };
        calls.push(entry);
        const chain = {
          eq: () => chain,
          order: (col) => {
            entry.orderBy = col;
            return chain;
          },
          limit: () => {
            if (table === "ask_nac_structured_facts") {
              return Promise.resolve({ data: [{ period_end: "2026-12-25" }], error: null });
            }
            if (table === "google_review_tracking_entries") {
              return Promise.resolve({ data: [{ review_date: "2026-12-25" }], error: null });
            }
            if (table === "foodics_import_batches") {
              return Promise.resolve({
                data: [{ period_end: null, uploaded_at: "2026-12-25T10:00:00Z", import_type: "sales" }],
                error: null,
              });
            }
            if (table === "google_review_snapshots") {
              return Promise.resolve({ data: [{ snapshot_date: "2026-12-25", branch_id: "khobar" }], error: null });
            }
            return Promise.resolve({ data: [], count: 0, error: null });
          },
        };
        return chain;
      },
    }));

    render(<DataHealthPanel />);

    await waitFor(() => {
      expect(screen.getByText("Review tracking current?")).toBeInTheDocument();
    });

    const reviewCall = calls.find((c) => c.table === "google_review_tracking_entries");
    const foodicsCall = calls.find((c) => c.table === "foodics_import_batches");

    expect(reviewCall).toEqual({
      table: "google_review_tracking_entries",
      columns: "review_date",
      orderBy: "review_date",
    });
    expect(foodicsCall).toEqual({
      table: "foodics_import_batches",
      columns: "period_end,uploaded_at,import_type",
      orderBy: "uploaded_at",
    });
    expect(screen.getAllByText(/2026-12-25/).length).toBeGreaterThanOrEqual(4);
  });

  test("shows Unavailable instead of zero when foodics import batches are missing", async () => {
    mockFrom.mockImplementation(() => ({
      select: () => {
        const chain = {
          eq: () => chain,
          order: () => chain,
          limit: () => Promise.resolve({ data: [], count: 0, error: null }),
        };
        return chain;
      },
    }));

    render(<DataHealthPanel />);

    await waitFor(() => {
      expect(screen.getByText("Foodics import current?")).toBeInTheDocument();
    });
    expect(screen.getByText(/Unavailable · unavailable/)).toBeInTheDocument();
  });
});

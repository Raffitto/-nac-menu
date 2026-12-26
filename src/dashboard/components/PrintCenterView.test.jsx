import fs from "fs";
import path from "path";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import PrintCenterView from "./PrintCenterView";
import { PRINT_CENTER_CATEGORIES, executiveBriefPrintJob } from "../print/commercialPrintJobs";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";

jest.mock("../hooks/useLiveCommercialData", () => ({
  useLiveCommercialData: () => ({
    loading: false,
    snapshot: {
      orders: {
        status: "live",
        netSales: 250000,
        covers: 3200,
        orderCount: 1400,
        avgCheck: 78.1,
        earliestDate: "2026-12-01",
        latestDate: "2026-12-25",
      },
      reconciliation: {
        status: "lagged",
        avgAbsVariancePct: 0.54,
        daysCount: 128,
        latestDate: "2026-11-12",
      },
      menuRollup: {
        status: "live",
        qrScans: 7155,
        itemOpens: 2943,
      },
      menuEngineering: {
        status: "live",
        topItems: [{ label: "truffle burger", classification: "Star", quantity: 140, sales: 11200 }],
      },
      creatorSales: {
        status: "live",
        leaders: [{ label: "abu sofian", orders: 85, guests: 240, netSales: 18500 }],
      },
      availabilityMatrix: [
        { domain: "POS Sales & Covers", status: "live", freshThrough: "2026-12-25", source: "commerce_orders" },
      ],
    },
  }),
}));

jest.mock("../hooks/useExecutiveUnifiedExport", () => ({
  useExecutiveUnifiedExport: () => ({
    busy: false,
    catalogItems: [],
    catalogLoading: false,
    loadUpsellCatalog: jest.fn(),
    generatePdf: jest.fn(),
  }),
}));

jest.mock("../exportCenter/ExportCenter", () => function MockExportCenter() {
  return <div data-testid="mock-export-center">Operational Reports Export Center</div>;
});

describe("PrintCenterView (Centralized Print Center)", () => {
  test("renders all 4 commercial document categories and switches between them", async () => {
    render(<PrintCenterView branchId="khobar" />);

    expect(PRINT_CENTER_CATEGORIES.map((c) => c.id)).toEqual([
      "recipes",
      "checklists",
      "reports",
      "management",
    ]);

    expect(screen.getByTestId("print-center-tab-recipes")).toBeInTheDocument();
    expect(screen.getByTestId("print-center-tab-checklists")).toBeInTheDocument();
    expect(screen.getByTestId("print-center-tab-reports")).toBeInTheDocument();
    expect(screen.getByTestId("print-center-tab-management")).toBeInTheDocument();

    // Management is active by default
    expect(screen.getByTestId("print-center-section-management")).toBeInTheDocument();

    // Switch to Checklists & SOPs
    fireEvent.click(screen.getByTestId("print-center-tab-checklists"));
    expect(screen.getByTestId("print-center-section-checklists")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Opening set-up/i })).toBeInTheDocument();

    // Switch to Recipes & Food Bible
    fireEvent.click(screen.getByTestId("print-center-tab-recipes"));
    expect(screen.getByTestId("print-center-section-recipes")).toBeInTheDocument();

    // Switch to Operational Reports
    fireEvent.click(screen.getByTestId("print-center-tab-reports"));
    expect(await screen.findByTestId("mock-export-center")).toBeInTheDocument();
  });

  test("executiveBriefPrintJob renders connected KPIs and Unavailable for missing financial/Google Places metrics", () => {
    const job = executiveBriefPrintJob(null, "khobar");
    const kpiRows = job.sections.find((s) => s.id === "executive-kpis").rows;
    expect(kpiRows).toContainEqual(["Net Sales (ex-VAT)", UNAVAILABLE_LABEL, UNAVAILABLE_LABEL]);
    expect(kpiRows).toContainEqual([
      "Google Places Live Rating",
      UNAVAILABLE_LABEL,
      "Server key GOOGLE_PLACES_API_KEY pending",
    ]);
    expect(kpiRows).toContainEqual([
      "Actual COGS / Payroll / Net Profit",
      UNAVAILABLE_LABEL,
      "Pending verified finance feed & Astra chart of accounts",
    ]);
  });

  test("strictly quarantines demoPrintJob from commercial Print Center modules", () => {
    const viewSrc = fs.readFileSync(path.join(__dirname, "PrintCenterView.jsx"), "utf8");
    const jobsSrc = fs.readFileSync(path.join(__dirname, "../print/commercialPrintJobs.js"), "utf8");

    expect(viewSrc).not.toContain("demoPrintJob");
    expect(jobsSrc).not.toContain("demoPrintJob");
  });
});

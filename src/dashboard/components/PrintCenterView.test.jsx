import fs from "fs";
import path from "path";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import PrintCenterView from "./PrintCenterView";
import { PRINT_CENTER_CATEGORIES, executiveBriefPrintJob } from "../print/commercialPrintJobs";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import { supabase } from "../../lib/supabase";

jest.mock("../context/RbacContext", () => ({
  useRbac: () => ({ profile: { authenticated: true, permissions: ["view:reports", "export:data"], allBranches: true, branchIds: ["khobar"] } }),
}));

jest.mock("../hooks/useWeeklyReporting", () => ({
  useWeeklyReporting: () => ({
    loading: false,
    snapshot: null,
    error: null,
    reload: jest.fn(),
  }),
}));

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

jest.mock("../../lib/supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

const RECIPE_SELECT =
  "id,name,recipe_type,output_quantity,output_unit,portion_count,portion_size,portion_unit,active";

function mockRecipeQuery(result) {
  const limit = jest.fn().mockResolvedValue(result);
  const order = jest.fn(() => ({ limit }));
  const eq = jest.fn(() => ({ order }));
  const select = jest.fn(() => ({ eq }));
  supabase.from.mockReturnValue({ select });
  return { select, eq, order, limit };
}

describe("PrintCenterView (Centralized Print Center)", () => {
  beforeEach(() => {
    mockRecipeQuery({ data: [], error: null });
  });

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
    expect(viewSrc).not.toMatch(/Marlon/i);
    expect(viewSrc).toContain("BOH Weekly Report");
    expect(viewSrc).toContain("Bar Weekly Report");
    expect(viewSrc).toContain("Generate Both Workbooks (BOH + Bar)");
  });

  test("queries inventory_recipes with production column names and maps them for display", async () => {
    const query = mockRecipeQuery({
      data: [
        {
          id: "r1",
          name: "Truffle Burger",
          recipe_type: "menu_item",
          output_quantity: 1,
          output_unit: "each",
          portion_count: null,
          portion_size: null,
          portion_unit: null,
          active: true,
        },
      ],
      error: null,
    });

    render(<PrintCenterView branchId="khobar" />);
    fireEvent.click(screen.getByTestId("print-center-tab-recipes"));

    expect(await screen.findByRole("heading", { name: "Truffle Burger" })).toBeInTheDocument();
    expect(screen.getByText("menu_item")).toBeInTheDocument();
    expect(screen.getByText(/Yield: 1 each/)).toBeInTheDocument();
    expect(screen.getByText(/Portions: Unavailable/)).toBeInTheDocument();

    expect(supabase.from).toHaveBeenCalledWith("inventory_recipes");
    expect(query.select).toHaveBeenCalledWith(RECIPE_SELECT);
    expect(query.eq).toHaveBeenCalledWith("active", true);

    const viewSrc = fs.readFileSync(path.join(__dirname, "PrintCenterView.jsx"), "utf8");
    expect(viewSrc).toContain(RECIPE_SELECT);
    expect(viewSrc).toContain('.eq("active", true)');
    expect(viewSrc).toContain("recipe.recipe_type");
    expect(viewSrc).toContain("recipe.output_quantity");
    expect(viewSrc).toContain("recipe.output_unit");
    expect(viewSrc).toContain("recipe.active");
    expect(viewSrc).not.toContain("yield_quantity");
    expect(viewSrc).not.toContain("yield_unit");
    expect(viewSrc).not.toContain("is_active");
  });
});

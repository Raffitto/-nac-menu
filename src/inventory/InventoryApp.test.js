import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import InventoryApp from "./InventoryApp";
import { fetchFoodBibleOverview, fetchCanonicalCostContext, fetchInventoryReferenceData, fetchInvoiceHistory, fetchIngredients, fetchInventoryStaffAccess } from "../lib/inventoryApi";
import { usePlatformSession } from "../dashboard/hooks/usePlatformSession";
import { fetchInventoryTruthFoundation, fetchInventoryTruthSales } from "../lib/inventoryTruthApi";
import { KNOWN_CASE_FIXTURE } from "./truth/knownCases.fixtures";

jest.mock("../dashboard/hooks/usePlatformSession", () => ({
  usePlatformSession: jest.fn(),
}));

jest.mock("../dashboard/components/NacAnalyticsSignIn", () => ({
  __esModule: true,
  default: ({ title }) => <div data-testid="inventory-sign-in">{title}</div>,
}));

jest.mock("../lib/supabase", () => ({
  supabase: { auth: { signOut: jest.fn() } },
}));

jest.mock("../lib/inventoryTruthApi",()=>({...jest.requireActual("../lib/inventoryTruthApi"),fetchInventoryTruthFoundation:jest.fn(),fetchInventoryTruthSales:jest.fn()}));

jest.mock("../lib/inventoryApi", () => ({
  approveInvoice: jest.fn(),
  confirmLineMapping: jest.fn(),
  createIngredient: jest.fn(),
  createRecipe: jest.fn(),
  fetchFoodBibleOverview: jest.fn(),
  fetchCanonicalCostContext: jest.fn(),
  fetchIngredientDependencySummary: jest.fn(),
  fetchIngredients: jest.fn(),
  fetchInventoryReferenceData: jest.fn(),
  fetchInventoryStaffAccess: jest.fn(),
  fetchInvoiceHistory: jest.fn(),
  fetchRecipeBundle: jest.fn(),
  fetchRecipeUsageCounts: jest.fn(),
  evaluateRecipeActivation: jest.fn(),
  activateRecipeVersion: jest.fn(),
  findDuplicateIngredient: jest.fn(),
  generateMatchCandidates: jest.fn(),
  getInvoiceSourceUrl: jest.fn(),
  rejectInvoice: jest.fn(),
  resolveInvoiceException: jest.fn(),
  retrieveOcrResult: jest.fn(),
  saveRecipeDraft: jest.fn(),
  setIngredientActive: jest.fn(),
  setRecipeActive: jest.fn(),
  triggerInvoiceOcr: jest.fn(),
  updateIngredient: jest.fn(),
  updateInvoiceReview: jest.fn(),
  uploadInvoice: jest.fn(),
}));

describe("InventoryApp", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState({}, "", "/inventory?branch=khobar&view=invoices");
    usePlatformSession.mockReturnValue({
      session: { user: { id: "user-1", email: "manager@nac.test" } },
      checked: true,
      issue: null,
    });
    fetchInvoiceHistory.mockResolvedValue([]);
    fetchInventoryReferenceData.mockResolvedValue({ ingredients: [], suppliers: [], locations: [] });
    fetchIngredients.mockResolvedValue([]);
    fetchFoodBibleOverview.mockResolvedValue({
      summary: { totalMenuItems: 0, complete: 0, inProgress: 0, missing: 0, needsAttention: 0, coveragePct: 0 },
      rows: [],
      recipes: [],
      ingredients: [],
      hasActiveIngredients: false,
    });
    fetchCanonicalCostContext.mockResolvedValue({ costByCanonicalId: {} });
    fetchInventoryStaffAccess.mockResolvedValue({
      vaultRole: "branch_manager",
      primaryBranchId: "khobar",
      branchIds: ["khobar"],
    });
  });

  test("stays inside NAC OS when opened from the main navigation", async () => {
    window.history.replaceState({}, "", "/?view=inventory");
    render(<InventoryApp embedded />);
    expect(await screen.findByText("Take photo")).toBeInTheDocument();
    expect(screen.getByText("Choose photo or PDF")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    expect(new URLSearchParams(window.location.search).get("view")).toBe("inventory");
  });

  test("requires authentication", () => {
    usePlatformSession.mockReturnValue({ session: null, checked: true, issue: null });
    render(<InventoryApp />);
    expect(screen.getByTestId("inventory-sign-in")).toHaveTextContent("Invoice intake");
  });

  test("shows invoice review, ingredients, and food bible tabs", async () => {
    render(<InventoryApp />);
    expect(await screen.findByTestId("inventory-tab-invoices")).toBeInTheDocument();
    expect(screen.getByTestId("inventory-tab-ingredients")).toBeInTheDocument();
    expect(screen.getByTestId("inventory-tab-food-bible")).toBeInTheDocument();
    expect(screen.getByTestId("inventory-tab-truth")).toBeInTheDocument();
    expect(screen.getByText("Upload supplier invoice")).toBeInTheDocument();
  });

  test("switches between inventory sections without breaking invoice review", async () => {
    render(<InventoryApp />);
    await screen.findByText("Upload supplier invoice");
    fireEvent.click(screen.getByTestId("inventory-tab-ingredients"));
    expect(await screen.findByTestId("ingredient-master-view")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("inventory-tab-food-bible"));
    expect(await screen.findByTestId("food-bible-view")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("inventory-tab-invoices"));
    expect(await screen.findByText("Upload supplier invoice")).toBeInTheDocument();
  });

  test("actual entry shows Hettin to authorized managers and loads only selected branch truth",async()=>{
    fetchInventoryStaffAccess.mockResolvedValue({vaultRole:"branch_manager",primaryBranchId:"hettin",branchIds:["hettin"]});
    fetchInventoryTruthFoundation.mockResolvedValue({branchId:"hettin",ingredients:[],recipes:[],versions:[],lines:[],catalogueItems:[],costStateByIngredientId:{},movements:[],stockCounts:[]});
    window.history.replaceState({},"","/inventory?branch=khobar&view=truth");
    render(<InventoryApp/>);
    expect(await screen.findByText("Loaded branch: hettin")).toBeInTheDocument();
    expect(screen.getByRole("combobox",{name:"Inventory branch"})).toHaveValue("hettin");
    expect(screen.queryByRole("option",{name:/Khobar/i})).not.toBeInTheDocument();
    expect(fetchInventoryTruthFoundation).toHaveBeenCalledWith(expect.objectContaining({branchId:"hettin"}));
    expect(new URLSearchParams(window.location.search).get("branch")).toBe("hettin");
  });

  test("actual network entry switches branch during delayed truth read without stale branch data",async()=>{
    let finishKhobar;
    const pending=new Promise(resolve=>{finishKhobar=resolve;});
    fetchInventoryStaffAccess.mockResolvedValue({vaultRole:"super_admin",branchIds:[]});
    const empty={ingredients:[],recipes:[],versions:[],lines:[],catalogueItems:[],costStateByIngredientId:{},movements:[],stockCounts:[]};
    fetchInventoryTruthFoundation.mockImplementation(({branchId})=>branchId==="khobar"?pending:Promise.resolve({...empty,branchId}));
    window.history.replaceState({},"","/inventory?branch=khobar&view=truth");
    render(<InventoryApp/>);
    await waitFor(()=>expect(fetchInventoryTruthFoundation).toHaveBeenCalledWith(expect.objectContaining({branchId:"khobar"})));
    expect(screen.getByRole("option",{name:/Hettin/i})).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox",{name:"Inventory branch"}),{target:{value:"hettin"}});
    expect(await screen.findByText("Loaded branch: hettin")).toBeInTheDocument();
    await act(async()=>finishKhobar({...empty,branchId:"khobar",ingredients:KNOWN_CASE_FIXTURE.ingredients}));
    expect(screen.queryByRole("button",{name:"Honey"})).not.toBeInTheDocument();
    expect(screen.getByText("Loaded branch: hettin")).toBeInTheDocument();
  });

});

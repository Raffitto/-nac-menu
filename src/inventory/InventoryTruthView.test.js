import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import InventoryTruthView from "./InventoryTruthView";
import { KNOWN_CASE_FIXTURE } from "./truth/knownCases.fixtures";
import { buildInventoryTruthResult } from "../lib/inventoryTruthApi";

jest.mock("../lib/inventoryApi", () => ({
  fetchInventoryStaffAccess: jest.fn(async () => ({
    vaultRole: "super_admin",
    branchIds: ["khobar", "riyadh", "jeddah"],
    primaryBranchId: "khobar",
  })),
}));

jest.mock("../lib/inventoryTruthApi", () => {
  const actual = jest.requireActual("../lib/inventoryTruthApi");
  return {
    ...actual,
    fetchInventoryTruthFoundation: jest.fn(),
    fetchInventoryTruthSales: jest.fn(),
  };
});

const { fetchInventoryTruthFoundation, fetchInventoryTruthSales } = require("../lib/inventoryTruthApi");
const { fetchInventoryStaffAccess } = require("../lib/inventoryApi");
const access = { vaultRole: "super_admin", branchIds:["khobar","riyadh"], primaryBranchId:"khobar" };
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}

describe("InventoryTruthView", () => {
  const foundation = {
    branchId: "khobar",
    ingredients: KNOWN_CASE_FIXTURE.ingredients,
    recipes: KNOWN_CASE_FIXTURE.recipes,
    versions: KNOWN_CASE_FIXTURE.versions,
    lines: KNOWN_CASE_FIXTURE.lines,
    catalogueItems: [],
    costStateByIngredientId: KNOWN_CASE_FIXTURE.costStateByIngredientId,
    movements: [],
    stockCounts: [],
  };

  beforeEach(() => {
    fetchInventoryStaffAccess.mockResolvedValue(access);
    fetchInventoryTruthFoundation.mockResolvedValue(foundation);
    fetchInventoryTruthSales.mockResolvedValue({
      rows: KNOWN_CASE_FIXTURE.salesRows,
      periodStart: "2026-08-02",
      periodEnd: "2026-08-08",
      branchId: "khobar",
    });
  });

  test("shows readiness and does not render actual or variance as zero", async () => {
    render(<InventoryTruthView
      branchId="khobar"
      access={{ vaultRole: "super_admin", branchIds: ["khobar"], primaryBranchId: "khobar" }}
    />);
    expect(await screen.findByTestId("inventory-truth-readiness")).toBeInTheDocument();
    expect(screen.getByTestId("inventory-readiness-panel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan inventory readiness" })).toBeInTheDocument();
    expect(screen.getByTestId("inventory-truth-actual").textContent).toMatch(/UNAVAILABLE/i);
    expect(screen.getByTestId("inventory-truth-actual").textContent).not.toMatch(/Actual consumption: 0/);
    expect(screen.getByTestId("inventory-truth-cost").textContent).toMatch(/Costed ingredients: 4/);
  });

  test("explorer traces theoretical honey after a sales period is calculated", async () => {
    render(<InventoryTruthView branchId="khobar" />);
    await screen.findByTestId("inventory-truth-ingredient-list");
    fireEvent.click(screen.getByRole("button", { name: "Calculate theoretical" }));
    await waitFor(() => expect(fetchInventoryTruthSales).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Honey" }));
    expect(await screen.findByTestId("inventory-truth-explorer")).toHaveTextContent("Honey");
    expect(screen.getByTestId("inventory-truth-trace")).toHaveTextContent("French Toast");
    expect(screen.getByTestId("inventory-truth-trace")).toHaveTextContent("House Salad");
    expect(screen.getByTestId("inventory-truth-explorer")).toHaveTextContent("Not computable");
    expect(screen.getByTestId("inventory-truth-explorer")).toHaveTextContent("Unavailable");
    const expected = buildInventoryTruthResult(foundation, {
      rows: KNOWN_CASE_FIXTURE.salesRows,
      periodStart: "2026-08-02",
      periodEnd: "2026-08-08",
    });
    const honey = expected.theoretical.rows.find((row) => row.canonicalIngredientId === "honey");
    expect(screen.getByTestId("inventory-truth-explorer")).toHaveTextContent(honey.quantityTheoreticallyConsumed);
  });

  test("branch switch drops delayed foundation and clears earlier ingredient selection", async () => {
    const pending=deferred();
    fetchInventoryTruthFoundation.mockImplementation(({branchId})=>branchId==="khobar"?pending.promise:Promise.resolve({
      ...foundation, branchId:"riyadh", ingredients:[{id:"j",canonical_name:"Riyadh ingredient",base_inventory_unit:"gram",active:true}],recipes:[],versions:[],lines:[],costStateByIngredientId:{}
    }));
    const {rerender}=render(<InventoryTruthView branchId="khobar" access={access} scopeIdentity="qa1"/>);
    await waitFor(()=>expect(fetchInventoryTruthFoundation).toHaveBeenCalledWith(expect.objectContaining({branchId:"khobar"})));
    rerender(<InventoryTruthView branchId="riyadh" access={access} scopeIdentity="qa1"/>);
    expect(await screen.findByRole("button",{name:"Riyadh ingredient"})).toBeInTheDocument();
    expect(screen.getByText("Loaded branch: riyadh")).toBeInTheDocument();
    await act(async()=>pending.resolve(foundation));
    expect(screen.queryByRole("button",{name:"Honey"})).not.toBeInTheDocument();
    expect(screen.getByText("Loaded branch: riyadh")).toBeInTheDocument();
  });

  test("changing dates drops the late calculation, diagnoses a successful empty read, and distinguishes read errors", async () => {
    const pending=deferred();
    fetchInventoryTruthSales.mockImplementationOnce(()=>pending.promise);
    render(<InventoryTruthView branchId="khobar" access={access}/>);
    await screen.findByTestId("inventory-truth-sales-idle");
    expect(screen.getByTestId("inventory-truth-cost")).toHaveTextContent("2026-07-15");
    fireEvent.click(screen.getByRole("button",{name:"Calculate theoretical"}));
    await screen.findByText(/Reading sales and recipe evidence/);
    const from=screen.getByLabelText("From"), to=screen.getByLabelText("To");
    fireEvent.change(from,{target:{value:"2026-08-01"}});
    fireEvent.change(to,{target:{value:"2026-08-09"}});
    expect(screen.getByTestId("inventory-truth-sales-idle")).toBeInTheDocument();
    await act(async()=>pending.resolve({rows:KNOWN_CASE_FIXTURE.salesRows,branchId:"khobar",periodStart:"2026-08-02",periodEnd:"2026-08-08",used:"canonical_commerce"}));
    expect(screen.queryByTestId("inventory-truth-sales-coverage")).not.toBeInTheDocument();
    expect(screen.getByTestId("inventory-truth-sales-idle")).toBeInTheDocument();
    fetchInventoryTruthSales.mockResolvedValueOnce({rows:[],branchId:"khobar",periodStart:"2026-08-01",periodEnd:"2026-08-09",used:"canonical_commerce",commerceStatus:"EMPTY",commerceComplete:true});
    fireEvent.click(screen.getByRole("button",{name:"Calculate theoretical"}));
    expect(await screen.findByTestId("inventory-truth-sales-empty")).toHaveTextContent("not verified zero restaurant sales");
    expect(fetchInventoryTruthSales).toHaveBeenLastCalledWith(expect.objectContaining({branchId:"khobar",periodStart:"2026-08-01",periodEnd:"2026-08-09"}));
    expect(screen.queryByTestId("inventory-truth-sales-idle")).not.toBeInTheDocument();
    fetchInventoryTruthSales.mockRejectedValueOnce(new Error("Fixture sales read failed"));
    fireEvent.click(screen.getByRole("button",{name:"Calculate theoretical"}));
    expect(await screen.findByText("Fixture sales read failed")).toBeInTheDocument();
    expect(screen.queryByTestId("inventory-truth-sales-empty")).not.toBeInTheDocument();
    fireEvent.change(from,{target:{value:"2026-08-10"}});
    expect(screen.getByRole("button",{name:"Calculate theoretical"})).toBeDisabled();
  });

  test("same-branch account change removes previous selection and pending result",async()=>{
    const pending=deferred();
    fetchInventoryTruthSales.mockImplementationOnce(()=>pending.promise);
    const {rerender}=render(<InventoryTruthView branchId="khobar" access={access} scopeIdentity="a"/>);
    await screen.findByRole("button",{name:"Honey"});
    fireEvent.click(screen.getByRole("button",{name:"Honey"}));
    expect(screen.getByTestId("inventory-truth-explorer")).toHaveTextContent("Honey");
    fireEvent.click(screen.getByRole("button",{name:"Calculate theoretical"}));
    rerender(<InventoryTruthView branchId="khobar" access={access} scopeIdentity="b"/>);
    expect(screen.queryByTestId("inventory-truth-explorer")).not.toBeInTheDocument();
    await screen.findByTestId("inventory-truth-sales-idle");
    await act(async()=>pending.resolve({rows:KNOWN_CASE_FIXTURE.salesRows,periodStart:"2026-08-02",periodEnd:"2026-08-08"}));
    expect(screen.queryByTestId("inventory-truth-sales-coverage")).not.toBeInTheDocument();
  });

});

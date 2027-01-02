import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import InventoryReadinessPanel from "./InventoryReadinessPanel";
import { fetchInventoryReadinessAudit } from "../lib/inventoryReadinessApi";

jest.mock("../lib/inventoryReadinessApi",()=>({fetchInventoryReadinessAudit:jest.fn()}));
const access={vaultRole:"super_admin",branchIds:["khobar","riyadh"]};
const props={branchId:"khobar",periodStart:"2026-12-20",periodEnd:"2026-12-26",access};
const audit=(branchId,name)=>({
  branchId,salesSource:"none",salesCoverage:{availableStart:null,availableEnd:null},
  recipes:{blocked:1,safeToActivate:0,reviewRequired:1,broken:0,mappingMissing:0,trueMissing:1,rows:[{recipeId:"r",recipeName:name,decision:"REVIEW_REQUIRED",soldQuantity:null,class:"TRUE_RECIPE_MISSING",reason:"Recipe absent"}]},
  costs:{activeIngredients:1,recoverable:0,withAnyEvidence:0,unmappedInvoiceLines:0,classCounts:{NO_PURCHASE_SOURCE:1},rows:[{ingredientId:"ing",name:"Fixture ingredient",class:"NO_PURCHASE_SOURCE",reason:"No evidence"}]},
  sales:{coveredToday:0,coveredIfSafeActivated:0,uncoveredToday:0,nameOnly:0},proposedIdentityRepairs:[],lifecycle:{gap:"Not activated"},
});
function deferred(){let resolve;const promise=new Promise(a=>{resolve=a;});return {promise,resolve};}
test("scan result is scoped to exact branch and date range; late older scan never appears",async()=>{
  const pending=deferred();
  fetchInventoryReadinessAudit.mockImplementationOnce(()=>pending.promise).mockResolvedValueOnce(audit("riyadh","Riyadh candidate"));
  const {rerender}=render(<InventoryReadinessPanel {...props}/>);
  expect(screen.getByTestId("inventory-readiness-idle")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Scan inventory readiness"}));
  rerender(<InventoryReadinessPanel {...props} branchId="riyadh" periodStart="2026-12-27" periodEnd="2026-12-30"/>);
  expect(screen.getByTestId("inventory-readiness-idle")).toBeInTheDocument();
  await act(async()=>pending.resolve(audit("khobar","Stale Khobar candidate")));
  expect(screen.queryByText("Stale Khobar candidate")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Scan inventory readiness"}));
  expect(await screen.findByTestId("inventory-readiness-result")).toHaveTextContent("source branch riyadh · requested 2026-12-27 – 2026-12-30");
  expect(screen.getByTestId("inventory-readiness-result")).toHaveTextContent("No usable sales item source");
  expect(screen.getByTestId("inventory-readiness-recipe-list")).toHaveTextContent("Riyadh candidate");
  fireEvent.change(screen.getByLabelText("Search recipes"),{target:{value:"not found"}});
  expect(screen.getByText("No blocked identities match this filter.")).toBeInTheDocument();
  rerender(<InventoryReadinessPanel {...props} branchId="riyadh" periodStart="2026-12-31" periodEnd="2027-01-01"/>);
  expect(screen.queryByTestId("inventory-readiness-result")).not.toBeInTheDocument();
  expect(screen.getByTestId("inventory-readiness-idle")).toBeInTheDocument();
});
test("successful empty scan is distinct from never run and error",async()=>{
  const empty=audit("khobar","unused");empty.recipes.rows=[];empty.recipes.blocked=0;empty.costs.rows=[];empty.costs.activeIngredients=0;
  fetchInventoryReadinessAudit.mockResolvedValueOnce(empty).mockRejectedValueOnce(new Error("Fixture read failed"));
  render(<InventoryReadinessPanel {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:"Scan inventory readiness"}));
  expect(await screen.findByTestId("inventory-readiness-result")).toHaveTextContent("Scan complete");
  expect(screen.queryByTestId("inventory-readiness-idle")).not.toBeInTheDocument();
  expect(screen.getByText("No blocked identities match this filter.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Scan inventory readiness"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Fixture read failed");
  expect(screen.queryByTestId("inventory-readiness-result")).not.toBeInTheDocument();
});

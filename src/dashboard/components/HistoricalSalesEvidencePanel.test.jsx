import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import HistoricalSalesEvidencePanel from "./HistoricalSalesEvidencePanel";
import { PERMISSIONS } from "../config/rbac";
import { buildHistoricalCreatorEvidence, fetchHistoricalCreatorEvidence } from "../services/historicalCreatorEvidence";

let mockAccount="account-a";
let mockProfile={authenticated:true,email:"manager@example.invalid",allBranches:true,branchIds:["khobar","hettin"],permissions:[PERMISSIONS.VIEW_REPORTS]};
jest.mock("../context/RbacContext",()=>({useRbac:()=>({session:{user:{id:mockAccount}},profile:mockProfile})}));
jest.mock("../services/historicalCreatorEvidence",()=>({
  ...jest.requireActual("../services/historicalCreatorEvidence"),
  fetchHistoricalCreatorEvidence:jest.fn(),
}));

const client={};
const weekEnding="2026-12-26";
function evidence(branchId,amount){
  return buildHistoricalCreatorEvidence({branchId,weekEnding,reads:[{
    start:"2026-01-01",end:weekEnding,ok:true,rows:[{
      branch_id:branchId,business_date:weekEnding,business_key:branchId+":1",report_type:"sales_by_creator",grain:"day",is_current:true,
      metrics:{net_sales:amount,order_count:2,guest_count:4},
    }],
  }]});
}

beforeEach(()=>{jest.clearAllMocks();mockAccount="account-a";mockProfile={authenticated:true,email:"manager@example.invalid",allBranches:true,branchIds:["khobar","hettin"],permissions:[PERMISSIONS.VIEW_REPORTS]};});

test("loads only after explicit disclosure, shows source basis and covered dates without treating missing as zero",async()=>{
  fetchHistoricalCreatorEvidence.mockResolvedValue(evidence("khobar",115));
  render(<HistoricalSalesEvidencePanel branchId="khobar" weekEnding={weekEnding} client={client}
    snapshot={{branchId:"khobar",weekEnding,commercial:{trend90:[{date:weekEnding,netSalesMinor:11500,orders:2,guests:4}]}}}/>);
  expect(fetchHistoricalCreatorEvidence).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Load historical evidence"}));
  await waitFor(()=>expect(screen.getAllByText("115.00 SAR")).toHaveLength(2));
  expect(screen.getByText(/1\/360 dates/)).toBeInTheDocument();
  expect(screen.getByText(/1\/1 compared dates agree/)).toBeInTheDocument();
  expect(screen.queryByText("0.00 SAR")).not.toBeInTheDocument();
});

test("changing branch/account never paints stale amounts, ignores a delayed previous-scope completion",async()=>{
  let resolveOld;
  fetchHistoricalCreatorEvidence.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve;}))
    .mockResolvedValueOnce(evidence("hettin",222))
    .mockResolvedValueOnce(evidence("hettin",333));
  const {rerender}=render(<HistoricalSalesEvidencePanel branchId="khobar" weekEnding={weekEnding} client={client}/>);
  fireEvent.click(screen.getByRole("button",{name:"Load historical evidence"}));
  await waitFor(()=>expect(fetchHistoricalCreatorEvidence).toHaveBeenCalledTimes(1));
  rerender(<HistoricalSalesEvidencePanel branchId="hettin" weekEnding={weekEnding} client={client}/>);
  await waitFor(()=>expect(screen.getAllByText("222.00 SAR")).toHaveLength(2));
  await act(async()=>{resolveOld(evidence("khobar",999));});
  expect(screen.queryByText("999.00 SAR")).not.toBeInTheDocument();
  mockAccount="account-b";
  rerender(<HistoricalSalesEvidencePanel branchId="hettin" weekEnding={weekEnding} client={client}/>);
  expect(screen.queryByText("222.00 SAR")).not.toBeInTheDocument();
  await waitFor(()=>expect(screen.getAllByText("333.00 SAR")).toHaveLength(2));
});

test("unavailable source displays explicit error and no made-up zero",async()=>{
  fetchHistoricalCreatorEvidence.mockRejectedValue(new Error("timeout"));
  render(<HistoricalSalesEvidencePanel branchId="khobar" weekEnding={weekEnding} client={client}/>);
  fireEvent.click(screen.getByRole("button",{name:"Load historical evidence"}));
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent(/unavailable/));
  expect(screen.queryByText("0.00 SAR")).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Retry historical source"})).toBeInTheDocument();
});

import { act, renderHook, waitFor } from "@testing-library/react";
import { useReviewExports } from "./useReviewExports";
import { fetchReviewEventsSummary } from "../../lib/intelligenceQueryApi";
import { exportReviewIntelligenceReport } from "../engines/exportEngine";
import { exportElementToPng } from "../utils/snapshotExport";

jest.mock("../../lib/supabase",()=>({supabase:{},isSupabaseConfigured:()=>true}));
jest.mock("../../lib/intelligenceQueryApi",()=>({fetchReviewEventsSummary:jest.fn()}));
jest.mock("../engines/exportEngine",()=>({exportReviewIntelligenceReport:jest.fn()}));
jest.mock("../utils/snapshotExport",()=>({exportElementToPng:jest.fn()}));
let mockRbac;
jest.mock("../context/RbacContext",()=>({useRbacOptional:()=>mockRbac}));
function profile(email){return {session:{user:{id:email}},profile:{authenticated:true,allBranches:true,email,role:"ceo",permissions:["export:data"]}};}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
const summary=(count)=>({qr_visits:count,converted_visits:1,staff:[],by_branch:[]});
beforeEach(()=>{mockRbac=profile("a@example.test");jest.clearAllMocks();});

test("account or branch/range change suppresses pending review workbook export",async()=>{
  const old=deferred(),fresh=deferred();
  fetchReviewEventsSummary.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(({branch,range})=>useReviewExports({branch,selectedRange:range}),{initialProps:{branch:"khobar",range:"7d"}});
  let oldTask;
  act(()=>{oldTask=result.current.exportSummaryXlsx();});
  await waitFor(()=>expect(fetchReviewEventsSummary).toHaveBeenCalledTimes(1));
  mockRbac=profile("b@example.test");
  rerender({branch:"khobar",range:"7d"});
  expect(result.current.busy.summary).toBe(false);
  await act(async()=>{old.resolve(summary(99));await oldTask;});
  expect(exportReviewIntelligenceReport).not.toHaveBeenCalled();
  let freshTask;
  act(()=>{freshTask=result.current.exportSummaryXlsx();});
  await waitFor(()=>expect(fetchReviewEventsSummary).toHaveBeenCalledTimes(2));
  await act(async()=>{fresh.resolve(summary(7));await freshTask;});
  expect(exportReviewIntelligenceReport).toHaveBeenCalledTimes(1);
  expect(exportReviewIntelligenceReport.mock.calls[0][0].canDownload()).toBe(true);
  rerender({branch:"riyadh",range:"today"});
  expect(exportReviewIntelligenceReport.mock.calls[0][0].canDownload()).toBe(false);
});

test("snapshot completion is gated after scope change or unmount",async()=>{
  const ongoing=deferred();
  exportElementToPng.mockReturnValueOnce(ongoing.promise);
  const {result,rerender,unmount}=renderHook(({range})=>useReviewExports({branch:"khobar",selectedRange:range}),{initialProps:{range:"7d"}});
  let task;
  act(()=>{task=result.current.exportSnapshotPng(document.createElement("div"));});
  const gate=exportElementToPng.mock.calls[0][2];
  expect(gate()).toBe(true);
  rerender({range:"today"});
  expect(gate()).toBe(false);
  rerender({range:"7d"});
  expect(gate()).toBe(false);
  unmount();
  await act(async()=>{ongoing.resolve();await task;});
  expect(gate()).toBe(false);
});

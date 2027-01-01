import { act, renderHook, waitFor } from "@testing-library/react";
import { useGoogleReviewMovement } from "./useGoogleReviewMovement";
import { fetchGoogleReviewSnapshots, upsertTodayGoogleReviewSnapshots } from "../utils/googleReviewSnapshotHistory";

jest.mock("../utils/googleReviewSnapshotHistory",()=>({
  fetchGoogleReviewSnapshots:jest.fn(),
  upsertTodayGoogleReviewSnapshots:jest.fn().mockResolvedValue({skipped:true}),
  buildAllBranchGoogleMovement:(rows)=>rows.map(row=>({branch_id:row.branch_id})),
}));
jest.mock("../services/branchReputationService",()=>({reputationBranchIds:(ids)=>["khobar","riyadh","jeddah"].filter(id=>ids.includes(id)),fetchLiveBranchReputation:jest.fn()}));

test("history never repaints revoked branches and does not recapture stored values",async()=>{
  let resolveOld;
  fetchGoogleReviewSnapshots.mockImplementation(ids=>ids[0]==="khobar"?new Promise(r=>{resolveOld=r}):Promise.resolve({data:[{branch_id:"jeddah"}],error:null}));
  const {result,rerender}=renderHook(({ids})=>useGoogleReviewMovement({branchIds:ids,captureOnLoad:true,byBranch:{khobar:{fromSnapshot:true,rating:4.5,totalReviews:4500}}}),{initialProps:{ids:["khobar"]}});
  expect(fetchGoogleReviewSnapshots).toHaveBeenCalledWith(["khobar"]);
  rerender({ids:["jeddah"]});
  await waitFor(()=>expect(result.current.movementByBranch.jeddah).toBeDefined());
  await act(async()=>{resolveOld({data:[{branch_id:"khobar"}],error:null})});
  expect(result.current.movementByBranch.khobar).toBeUndefined();
  expect(upsertTodayGoogleReviewSnapshots).not.toHaveBeenCalled();
});

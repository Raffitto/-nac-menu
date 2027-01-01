import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { GooglePlacesProvider, useGooglePlacesContext } from "./GooglePlacesContext";
import { fetchLatestBranchReputation, fetchLiveBranchReputation } from "../services/branchReputationService";
import { upsertTodayGoogleReviewSnapshots } from "../utils/googleReviewSnapshotHistory";
import GoogleReputationBadge from "../components/GoogleReputationBadge";

jest.mock("../services/branchReputationService", () => ({
  reputationBranchIds: (ids) => ["khobar", "riyadh", "jeddah"].filter((id) => ids.includes(id)),
  fetchLatestBranchReputation: jest.fn(),
  fetchLiveBranchReputation: jest.fn(),
  selectBranchReputation: (stored, live) => live?.rating != null ? {...live,fromSnapshot:false} : stored || live,
}));
jest.mock("../utils/googleReviewSnapshotHistory", () => ({upsertTodayGoogleReviewSnapshots: jest.fn().mockResolvedValue({})}));

function Reader() {
  const {byBranch,scopeIds,loadingByBranch}=useGooglePlacesContext();
  return <div><span data-testid="scope">{scopeIds.join(",")}</span>{scopeIds.map(id=><GoogleReputationBadge key={id} metrics={byBranch[id]} loading={loadingByBranch[id]}/>)}</div>;
}

beforeEach(()=>{jest.clearAllMocks();upsertTodayGoogleReviewSnapshots.mockResolvedValue({});});

test("empty scope does not fetch or capture all branches", () => {
  render(<GooglePlacesProvider branchIds={[]}><Reader/></GooglePlacesProvider>);
  expect(screen.getByTestId("scope")).toBeEmptyDOMElement();
  expect(fetchLatestBranchReputation).not.toHaveBeenCalled();
  expect(fetchLiveBranchReputation).not.toHaveBeenCalled();
  expect(upsertTodayGoogleReviewSnapshots).not.toHaveBeenCalled();
});

test("stored rating is visible immediately, late unauthorized results cannot paint or capture", async () => {
  let resolveOld;
  fetchLatestBranchReputation.mockImplementation(id=>Promise.resolve(id==="khobar"?{rating:4.5,totalReviews:4500,fromSnapshot:true,lastUpdated:"2026-12-24"}:null));
  fetchLiveBranchReputation.mockImplementation(id=>id==="khobar"?new Promise(r=>{resolveOld=r}):Promise.resolve({rating:4.8,totalReviews:150}));
  const {rerender}=render(<GooglePlacesProvider branchIds={["khobar"]}><Reader/></GooglePlacesProvider>);
  await waitFor(()=>expect(screen.getByText("Stored Google snapshot · 2026-12-24")).toBeInTheDocument());
  expect(upsertTodayGoogleReviewSnapshots).not.toHaveBeenCalled();
  rerender(<GooglePlacesProvider branchIds={["jeddah"]}><Reader/></GooglePlacesProvider>);
  expect(screen.queryByText("Stored Google snapshot · 2026-12-24")).not.toBeInTheDocument();
  await waitFor(()=>expect(upsertTodayGoogleReviewSnapshots).toHaveBeenCalledWith({jeddah:expect.objectContaining({rating:4.8})}));
  await act(async()=>{resolveOld({rating:5,totalReviews:999})});
  expect(screen.queryByText("5.0")).not.toBeInTheDocument();
  expect(upsertTodayGoogleReviewSnapshots).toHaveBeenCalledTimes(1);
});

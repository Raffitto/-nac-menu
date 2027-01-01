import { renderHook, waitFor, act } from "@testing-library/react";
import useBranchReputation from "./useBranchReputation";
import { fetchLatestBranchReputation, fetchLiveBranchReputation } from "../services/branchReputationService";

jest.mock("../services/branchReputationService", () => ({
  reputationBranchIds: (ids) => ["khobar", "riyadh", "jeddah"].filter((id) => ids.includes(id)),
  fetchLatestBranchReputation: jest.fn(),
  fetchLiveBranchReputation: jest.fn(),
  selectBranchReputation: (snapshot, live) => live?.rating != null ? live : snapshot || live,
}));

const saved = { rating: 4.5, totalReviews: 4636, fromSnapshot: true, lastUpdated: "2027-01-01" };
describe("useBranchReputation", () => {
  beforeEach(() => jest.clearAllMocks());

  test("shows stored evidence before live proxy completes and preserves it on failure", async () => {
    let resolveLive;
    fetchLatestBranchReputation.mockResolvedValue(saved);
    fetchLiveBranchReputation.mockImplementation(() => new Promise((r) => { resolveLive = r; }));
    const { result } = renderHook(() => useBranchReputation(["khobar"]));
    await waitFor(() => expect(result.current.byBranch.khobar).toEqual(saved));
    expect(result.current.loadingByBranch.khobar).toBe(true);
    await act(async () => { resolveLive({ rating: null, error: "network" }); });
    expect(result.current.byBranch.khobar).toEqual(saved);
    expect(result.current.loadingByBranch.khobar).toBe(false);
  });

  test("permission change hides previous branch immediately and rejects late responses", async () => {
    let resolveOld;
    fetchLatestBranchReputation.mockImplementation((id) =>
      id === "khobar" ? new Promise((r) => { resolveOld = r; }) : Promise.resolve(null)
    );
    fetchLiveBranchReputation.mockImplementation((id) => Promise.resolve({ rating: id === "khobar" ? 4.5 : 4.2 }));
    const { result, rerender } = renderHook(({ ids }) => useBranchReputation(ids), { initialProps: { ids: ["khobar"] } });
    await waitFor(() => expect(result.current.byBranch.khobar?.rating).toBe(4.5));
    rerender({ ids: ["jeddah"] });
    expect(result.current.byBranch.khobar).toBeUndefined();
    await waitFor(() => expect(result.current.byBranch.jeddah?.rating).toBe(4.2));
    await act(async () => { resolveOld(saved); });
    expect(result.current.byBranch.khobar).toBeUndefined();
    expect(result.current.byBranch.jeddah?.rating).toBe(4.2);
  });
});

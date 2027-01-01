import {
  reputationBranchIds, snapshotReputation, selectBranchReputation,
  fetchLatestBranchReputation, fetchLiveBranchReputation,
} from "./branchReputationService";
import { fetchBranchGooglePlaceMetrics } from "./googlePlacesService";

jest.mock("../../lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: () => true }));
jest.mock("./googlePlacesService", () => ({ fetchBranchGooglePlaceMetrics: jest.fn() }));

const snapshot = { branch_id: "khobar", rating: "4.5", review_count: "4636", snapshot_date: "2027-01-01" };

function mockSnapshotClient(result) {
  const q = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    not: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue(result),
  };
  return { from: jest.fn().mockReturnValue(q), q };
}

describe("Branches management reputation", () => {
  beforeEach(() => jest.clearAllMocks());

  test("only explicitly permitted, tracked branches are eligible; Hettin stays untracked", () => {
    expect(reputationBranchIds(["hettin", "khobar", "unknown", "khobar"])).toEqual(["khobar"]);
    expect(reputationBranchIds([])).toEqual([]);
  });

  test("uses real latest row and preserves source date", async () => {
    const client = mockSnapshotClient({ data: [snapshot], error: null });
    const result = await fetchLatestBranchReputation("khobar", client);
    expect(result).toEqual({ rating: 4.5, totalReviews: 4636, fromSnapshot: true, lastUpdated: "2027-01-01" });
    expect(client.from).toHaveBeenCalledWith("google_review_snapshots");
    expect(client.q.eq).toHaveBeenCalledWith("branch_id", "khobar");
    expect(client.q.order).toHaveBeenCalledWith("snapshot_date", { ascending: false });
    expect(client.q.limit).toHaveBeenCalledWith(1);
    await fetchLatestBranchReputation("hettin", client);
    expect(client.from).toHaveBeenCalledTimes(1);
  });

  test("keeps stored snapshot when live rate is unavailable", () => {
    const saved = snapshotReputation(snapshot, "khobar");
    expect(selectBranchReputation(saved, { rating: null, error: "network" })).toBe(saved);
    expect(selectBranchReputation(saved, { rating: 0, totalReviews: 0 })).toBe(saved);
  });

  test("live rating wins without mixing counts from different captures", () => {
    const saved = snapshotReputation(snapshot, "khobar");
    expect(selectBranchReputation(saved, { rating: 4.6, totalReviews: null })).toEqual({ rating: 4.6, totalReviews: null, fromSnapshot: false });
    expect(selectBranchReputation(null, { rating: -1, totalReviews: 100 })).toEqual(expect.objectContaining({ rating: null, totalReviews: null, unavailable: true }));
  });

  test("missing/cross-branch/invalid evidence never becomes zero or a substituted branch", async () => {
    expect(snapshotReputation(snapshot, "jeddah")).toBeNull();
    expect(snapshotReputation({ ...snapshot, rating: null }, "khobar")).toBeNull();
    expect(snapshotReputation({ ...snapshot, review_count: null }, "khobar").totalReviews).toBeNull();
    const failed = mockSnapshotClient({ error: { message: "denied" }, data: [snapshot] });
    expect(await fetchLatestBranchReputation("khobar", failed)).toBeNull();
  });

  test("live call is per branch, never network fallback", async () => {
    fetchBranchGooglePlaceMetrics.mockResolvedValue({ khobar: { rating: 4.5 }, jeddah: { rating: 4.9 } });
    expect(await fetchLiveBranchReputation("khobar")).toEqual({ rating: 4.5 });
    expect(fetchBranchGooglePlaceMetrics).toHaveBeenCalledWith("khobar");
    expect(await fetchLiveBranchReputation("hettin")).toBeNull();
    expect(fetchBranchGooglePlaceMetrics).toHaveBeenCalledTimes(1);
  });
});

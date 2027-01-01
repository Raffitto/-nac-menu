import { comparisonBranchIds, fetchBranchCommercialComparison } from "./branchComparisonService";
import { fetchLiveCommercialSnapshot } from "./liveCommercialDataService";

jest.mock("./liveCommercialDataService", () => ({
  fetchLiveCommercialSnapshot: jest.fn(),
}));

describe("branchComparisonService", () => {
  beforeEach(() => jest.clearAllMocks());

  test("omits Hettin from public-facing network comparison unless the profile is explicitly scoped to it", () => {
    expect(comparisonBranchIds({ authenticated: true, allBranches: true })).toEqual(["khobar", "riyadh", "jeddah"]);
    expect(comparisonBranchIds({ authenticated: true, allBranches: false, branchScope: "khobar" })).toEqual([]);
  });

  test("one failed branch cannot erase a verified branch and never becomes zero", async () => {
    fetchLiveCommercialSnapshot.mockImplementation(({ branchId }) => {
      if (branchId === "riyadh") return Promise.reject(new Error("timeout"));
      if (branchId === "jeddah") return Promise.resolve({ orders: { status: "unavailable" } });
      return Promise.resolve({ orders: { status: "live", netSales: 1234.56, covers: 45, latestDate: "2027-01-01" } });
    });
    const result = await fetchBranchCommercialComparison({ profile: { authenticated: true, allBranches: true } });
    expect(result.status).toBe("partial");
    expect(result.rows).toEqual([
      { branchId: "khobar", netSales: 1234.56, covers: 45, latestDate: "2027-01-01", status: "live" },
      { branchId: "riyadh", netSales: null, covers: null, latestDate: null, status: "unavailable" },
      { branchId: "jeddah", netSales: null, covers: null, latestDate: null, status: "unavailable" },
    ]);
    expect(fetchLiveCommercialSnapshot.mock.calls.map(([args]) => args.branchId)).toEqual(["khobar", "riyadh", "jeddah"]);
  });

  test("a role without cross-branch rights fetches nothing", async () => {
    const result = await fetchBranchCommercialComparison({ profile: { authenticated: true, allBranches: false, branchScope: "khobar" } });
    expect(result.status).toBe("unavailable");
    expect(fetchLiveCommercialSnapshot).not.toHaveBeenCalled();
  });
});

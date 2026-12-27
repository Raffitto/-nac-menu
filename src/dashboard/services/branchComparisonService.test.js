import { comparisonBranchIds } from "./branchComparisonService";

describe("branchComparisonService", () => {
  test("omits Hettin from public-facing network comparison unless the profile is explicitly scoped to it", () => {
    expect(comparisonBranchIds({ authenticated: true, allBranches: true })).toEqual(["khobar", "riyadh", "jeddah"]);
    expect(comparisonBranchIds({ authenticated: true, allBranches: false, branchScope: "khobar" })).toEqual([]);
  });
});

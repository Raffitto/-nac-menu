import { resolveOverviewCommercialBranch } from "./overviewCommercialBranch";

describe("resolveOverviewCommercialBranch", () => {
  test("missing or pending RBAC is not implicit access",()=>{
    expect(resolveOverviewCommercialBranch("khobar",null)).toBeNull();
    expect(resolveOverviewCommercialBranch("khobar",{authenticated:true,assignmentPending:true,allBranches:true})).toBeNull();
  });

  test("network overview uses Khobar only when Khobar is allowed", () => {
    expect(resolveOverviewCommercialBranch(null, {
      authenticated: true,
      allBranches: true,
      branchIds: ["khobar", "riyadh", "jeddah"],
    })).toBe("khobar");
  });

  test("a manager without Khobar access never receives Khobar sales", () => {
    expect(resolveOverviewCommercialBranch("all", {
      authenticated: true,
      allBranches: false,
      branchIds: ["riyadh"],
      branchScope: "riyadh",
    })).toBe("riyadh");
    expect(resolveOverviewCommercialBranch("khobar", {
      authenticated: true,
      allBranches: false,
      branchIds: ["riyadh"],
      branchScope: "riyadh",
    })).toBe("riyadh");
    expect(resolveOverviewCommercialBranch(null, {
      authenticated: true,
      allBranches: false,
      branchIds: [],
    })).toBeNull();
  });

  test("an explicit allowed branch is respected", () => {
    expect(resolveOverviewCommercialBranch("jeddah", {
      authenticated: true,
      allBranches: true,
      branchIds: ["khobar", "riyadh", "jeddah"],
    })).toBe("jeddah");
  });
});

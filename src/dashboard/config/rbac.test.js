import {
  RBAC_ROLES,
  PERMISSIONS,
  resolveRbacProfile,
  canAccessNav,
  canAccessIntelligenceTab,
  canAccessReviewsTab,
  allowedBranchIds,
  isBranchAllowed,
  resolveEffectiveBranch,
  filterRowsByBranchScope,
  buildBranchFilterOptions,
  reviewAllowedBranchIds,
  buildReviewBranchFilterOptions,
} from "./rbac";
import {
  operationalBrandDisplay,
  normalizeOperationalBrandLabel,
} from "../utils/branchIdentity";
import { filterRowsByRbacProfile, canFetchCrossBranchComparison } from "../../lib/rbacQueryScope";

function mockSession(email) {
  return { user: { email } };
}

describe("NAC OS RBAC", () => {
  describe("Developer (Raffi)", () => {
    const profile = resolveRbacProfile(mockSession("raffi@nac.com"));

    test("has full branch access", () => {
      expect(profile.role).toBe(RBAC_ROLES.DEVELOPER);
      expect(profile.allBranches).toBe(true);
      expect(allowedBranchIds(profile)).toEqual(["khobar", "riyadh", "jeddah", "hettin"]);
    });

    test("maps Drive login email to developer Reports access", () => {
      const drive = resolveRbacProfile(mockSession("raffiazarian2@gmail.com"));
      expect(drive.role).toBe(RBAC_ROLES.DEVELOPER);
      expect(canAccessNav(drive, "reports")).toBe(true);
    });

    test("can access all nav and intelligence surfaces", () => {
      expect(canAccessNav(profile, "branches")).toBe(true);
      expect(canAccessNav(profile, "intelligence")).toBe(true);
      expect(canAccessNav(profile, "reports")).toBe(true);
      expect(canAccessNav(profile, "food-bible")).toBe(true);
      expect(canAccessNav(profile, "inventory")).toBe(true);
      expect(canAccessIntelligenceTab(profile, "competitive")).toBe(true);
      expect(canAccessIntelligenceTab(profile, "executive")).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_SYSTEM)).toBe(true);
    });

    test("does not filter cross-branch payloads", () => {
      const rows = [
        { branch_id: "khobar", count: 1 },
        { branch_id: "riyadh", count: 2 },
      ];
      expect(filterRowsByBranchScope(profile, rows)).toHaveLength(2);
      expect(canFetchCrossBranchComparison(profile)).toBe(true);
    });
  });

  describe("CEO (Ahmad)", () => {
    const profile = resolveRbacProfile(mockSession("ahmad@nac.com"));

    test("sees all branches without system config", () => {
      expect(profile.role).toBe(RBAC_ROLES.CEO);
      expect(profile.allBranches).toBe(true);
      expect(canAccessNav(profile, "branches")).toBe(true);
      expect(canAccessIntelligenceTab(profile, "executive")).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_SYSTEM)).toBe(false);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_MENU)).toBe(false);
      expect(hasPerm(profile, PERMISSIONS.VIEW_MENU)).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.VIEW_INVENTORY)).toBe(true);
      expect(canAccessNav(profile, "inventory")).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.VIEW_EXECUTIVE_EXPORT)).toBe(true);
    });
  });

  describe("Network GM (Fady)", () => {
    const profile = resolveRbacProfile(mockSession("fady@nac.com"));

    test("maps production account to network GM", () => {
      const production = resolveRbacProfile(mockSession("fady.aly@nacriyadh.com"));
      expect(production.role).toBe(RBAC_ROLES.NETWORK_GM);
      expect(production.branchScope).toBe(null);
      expect(production.allBranches).toBe(true);
    });

    test("old production environment overrides cannot downgrade the approved exception", () => {
      const previous = process.env.REACT_APP_RBAC_USERS;
      process.env.REACT_APP_RBAC_USERS = JSON.stringify([{
        emails: ["fady.aly@nacriyadh.com"],
        role: "branch_gm",
        branchScope: "khobar",
        name: "Fady",
      }]);
      try {
        const production = resolveRbacProfile(mockSession("fady.aly@nacriyadh.com"));
        expect(production.role).toBe(RBAC_ROLES.NETWORK_GM);
        expect(production.allBranches).toBe(true);
        expect(production.permissions).toContain(PERMISSIONS.VIEW_NETWORK_REVIEWS);
      } finally {
        if (previous === undefined) delete process.env.REACT_APP_RBAC_USERS;
        else process.env.REACT_APP_RBAC_USERS = previous;
      }
    });

    test("has all branch operational visibility but no system ownership", () => {
      expect(profile.role).toBe(RBAC_ROLES.NETWORK_GM);
      expect(profile.allBranches).toBe(true);
      expect(allowedBranchIds(profile)).toEqual(["khobar", "riyadh", "jeddah", "hettin"]);
      expect(resolveEffectiveBranch(profile, "riyadh")).toBe("riyadh");
      expect(canAccessNav(profile, "branches")).toBe(true);
      expect(canAccessIntelligenceTab(profile, "competitive")).toBe(true);
      expect(canAccessReviewsTab(profile, "branches")).toBe(true);
      expect(canFetchCrossBranchComparison(profile)).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_SYSTEM)).toBe(false);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_MENU)).toBe(true);
      expect(hasPerm(profile, PERMISSIONS.MANAGE_IMPORTS)).toBe(true);
    });

    test("cross-branch operational payloads and branch filter are available", () => {
      const rows = [
        { branch_id: "khobar", net_sales: 100 },
        { branch_id: "riyadh", net_sales: 200 },
        { branch_id: "jeddah", net_sales: 50 },
      ];
      expect(filterRowsByRbacProfile(profile, rows)).toHaveLength(3);
      expect(buildBranchFilterOptions(profile)[0].value).toBe("all");
      expect(reviewAllowedBranchIds(profile)).toEqual(["khobar", "riyadh", "jeddah", "hettin"]);
    });
  });

  describe("Riyadh GM (Armel)", () => {
    const profile = resolveRbacProfile(mockSession("armel@nac.com"));

    test("is scoped to riyadh only", () => {
      expect(profile.branchScope).toBe("riyadh");
      expect(allowedBranchIds(profile)).toEqual(["riyadh"]);
      expect(resolveEffectiveBranch(profile, "jeddah")).toBe("riyadh");
      expect(reviewAllowedBranchIds(profile)).toEqual(["riyadh"]);
      expect(canAccessReviewsTab(profile, "branches")).toBe(false);
    });
  });

  describe("Jeddah GM (Usama)", () => {
    const profile = resolveRbacProfile(mockSession("usama@nac.com"));

    test("is scoped to jeddah only", () => {
      expect(profile.branchScope).toBe("jeddah");
      expect(allowedBranchIds(profile)).toEqual(["jeddah"]);
      expect(reviewAllowedBranchIds(profile)).toEqual(["jeddah"]);
    });
  });

  describe("branch normalization", () => {
    test("maps NAC Khobar to operational brand NAC", () => {
      expect(operationalBrandDisplay("khobar")).toBe("NAC");
      expect(normalizeOperationalBrandLabel("NAC Khobar")).toBe("NAC");
    });

    test("preserves canonical branch ids internally", () => {
      expect(resolveEffectiveBranch(resolveRbacProfile(mockSession("fady@nac.com")), "khobar")).toBe(
        "khobar",
      );
    });
  });

  describe("staging owner", () => {
    const previous = process.env.REACT_APP_NAC_STAGING;
    beforeEach(() => {
      process.env.REACT_APP_NAC_STAGING = "1";
    });
    afterEach(() => {
      if (previous === undefined) delete process.env.REACT_APP_NAC_STAGING;
      else process.env.REACT_APP_NAC_STAGING = previous;
    });

    test("uses a database role assignment for Khobar, Laysen Valley, and Jeddah", () => {
      const profile = resolveRbacProfile(mockSession("raffiazarian3@gmail.com"), {
        role: RBAC_ROLES.BRANCH_GM,
        branchIds: ["khobar", "riyadh", "jeddah"],
      });
      expect(profile.unmapped).toBeUndefined();
      expect(profile.role).toBe(RBAC_ROLES.BRANCH_GM);
      expect(profile.allBranches).toBe(false);
      expect(allowedBranchIds(profile)).toEqual(["khobar", "riyadh", "jeddah"]);
      expect(resolveEffectiveBranch(profile, "jeddah")).toBe("jeddah");
      expect(resolveEffectiveBranch(profile, "hettin")).toBe("khobar");
      expect(isBranchAllowed(profile, "hettin")).toBe(false);
    });

    test("stays unmapped without a database assignment", () => {
      const profile = resolveRbacProfile(mockSession("raffiazarian3@gmail.com"));
      expect(profile.unmapped).toBe(true);
      expect(allowedBranchIds(profile)).toEqual([]);
    });
  });

  describe("unmapped authenticated users", () => {
    const profile = resolveRbacProfile(mockSession("unknown@example.com"));

    test("are restricted with no branch data", () => {
      expect(profile.role).toBe(RBAC_ROLES.RESTRICTED);
      expect(profile.unmapped).toBe(true);
      expect(allowedBranchIds(profile)).toEqual([]);
      expect(canAccessNav(profile, "intelligence")).toBe(false);
      expect(canAccessNav(profile, "food-bible")).toBe(false);
      expect(canAccessNav(profile, "inventory")).toBe(false);
    });
  });
});

function hasPerm(profile, permission) {
  return (profile.permissions || []).includes(permission);
}

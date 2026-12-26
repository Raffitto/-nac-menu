import {
  PRESENTATION_STOPS,
  READINESS_TIERS,
  canJumpToStop,
  clampTourIndex,
  presentationTourAllowed,
} from "./presentationTour";

const profile = { authenticated: true, branchScope: "khobar", role: "branch_gm" };
const validCtx = {
  hostname: "127.0.0.1",
  search: "?demo-evidence=1",
  profile,
  canAccessNav: () => true,
};

test("presentationTourAllowed enforces loopback or non-production staging preview host, authenticated Khobar scope, and overview nav", () => {
  expect(presentationTourAllowed(validCtx)).toBe(true);
  expect(presentationTourAllowed({ ...validCtx, hostname: "6b2ee8fefdde2da2015d4c34--nac-os.netlify.app", search: "", production: false })).toBe(true);
  expect(presentationTourAllowed({ ...validCtx, hostname: "preview--nac-os.netlify.app", search: "?demo-evidence=1", production: false })).toBe(true);
  for (const override of [
    { hostname: "nac-os.netlify.app" },
    { hostname: "nac-os.netlify.app", search: "?demo-evidence=1", production: false },
    { hostname: "preview--nac-os.netlify.app", production: true },
    { hostname: "preview--nac-os.netlify.app", search: "?demo-evidence=0" },
    { hostname: "preview.netlify.app" },
    { search: "?demo-evidence=0" },
    { search: "" },
    { hostname: "preview--nac-os.netlify.app", search: "", profile: { ...profile, authenticated: false } },
    { profile: { ...profile, authenticated: false } },
    { profile: { ...profile, assignmentPending: true } },
    { profile: { ...profile, branchScope: "riyadh" } },
    { hostname: "preview--nac-os.netlify.app", search: "", profile: { ...profile, branchScope: "riyadh" } },
    { canAccessNav: () => false },
    { hostname: "preview--nac-os.netlify.app", search: "", canAccessNav: () => false },
  ]) {
    expect(presentationTourAllowed({ ...validCtx, ...override })).toBe(false);
  }
});

test("PRESENTATION_STOPS covers all 8 unified OS chapters in order", () => {
  expect(PRESENTATION_STOPS).toHaveLength(8);
  expect(PRESENTATION_STOPS.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(PRESENTATION_STOPS[0].externalHref).toBe("/?view=restaurant&demo=1");
  expect(clampTourIndex(-5)).toBe(0);
  expect(clampTourIndex(99)).toBe(7);
  expect(clampTourIndex(3)).toBe(3);
});

test("canJumpToStop respects external links and RBAC nav checks", () => {
  expect(canJumpToStop(PRESENTATION_STOPS[0], () => false)).toBe(true);
  expect(canJumpToStop(PRESENTATION_STOPS[2], (v) => v === "inventory")).toBe(true);
  expect(canJumpToStop(PRESENTATION_STOPS[2], () => false)).toBe(false);
});

test("READINESS_TIERS includes verified 25 Dec 2026 Foodics audit counts", () => {
  expect(READINESS_TIERS.map((t) => t.id)).toEqual([
    "release-ready",
    "demo-rehearsal",
    "gated-reconciliation",
  ]);
  const gatedText = READINESS_TIERS[2].items.join(" ");
  expect(gatedText).toContain("1,699 inventory items");
  expect(gatedText).toContain("719 products");
  expect(gatedText).toContain("465 cross-type SKU collisions");
});

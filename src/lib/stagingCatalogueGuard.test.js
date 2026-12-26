import {
  PRODUCTION_PROJECT_REF,
  STAGING_PROJECT_REF,
  applyStagingDraftItemWrite,
  assertStagingCatalogueTarget,
  isStagingCatalogueMode,
  stagingGuestVisibleWriteRefusal,
  stagingPublishRefusal,
} from "./stagingCatalogueGuard";

const stagingEnv = {
  REACT_APP_NAC_STAGING: "1",
  REACT_APP_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co`,
};

const productionOnStaging = {
  REACT_APP_NAC_STAGING: "1",
  REACT_APP_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
};

describe("stagingCatalogueGuard", () => {
  test("staging mode is off unless the staging flag is set", () => {
    expect(isStagingCatalogueMode({})).toBe(false);
    expect(isStagingCatalogueMode({ REACT_APP_NAC_STAGING: "1" })).toBe(true);
  });

  test("staging refuses the live guest catalogue project", () => {
    expect(assertStagingCatalogueTarget(productionOnStaging)).toEqual({
      ok: false,
      reason: "production_database",
    });
  });

  test("staging accepts only the isolated staging project", () => {
    expect(assertStagingCatalogueTarget(stagingEnv)).toEqual({ ok: true });
    expect(
      assertStagingCatalogueTarget({
        REACT_APP_NAC_STAGING: "1",
        REACT_APP_SUPABASE_URL: "https://example.supabase.co",
      }),
    ).toEqual({ ok: false, reason: "supabase_project_forbidden" });
  });

  test("production builds keep the live guest catalogue URL", () => {
    expect(
      assertStagingCatalogueTarget({
        REACT_APP_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toEqual({ ok: true, staging: false });
  });

  test("preview hosts refuse the live guest catalogue even without the staging flag", () => {
    expect(
      assertStagingCatalogueTarget({
        hostname: "deploy-preview-96--nac-os.netlify.app",
        REACT_APP_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toEqual({ ok: false, reason: "production_database" });
  });

  test("the live OS host can keep the production catalogue URL", () => {
    expect(
      assertStagingCatalogueTarget({
        hostname: "nac-os.netlify.app",
        REACT_APP_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toEqual({ ok: true, staging: false });
  });

  test("staging create stays a hidden draft and does not become guest-visible", () => {
    expect(
      applyStagingDraftItemWrite(
        { name_en: "Draft item", active: true, hidden_until: null },
        stagingEnv,
      ),
    ).toEqual({
      name_en: "Draft item",
      active: false,
      hidden_until: null,
    });
  });

  test("staging cannot edit a live guest-visible row", () => {
    expect(
      stagingGuestVisibleWriteRefusal(
        { active: true, hidden_until: null },
        stagingEnv,
      ),
    ).toMatch(/live guest catalogue/i);
  });

  test("staging can edit an already hidden draft row", () => {
    expect(
      stagingGuestVisibleWriteRefusal(
        { active: false, hidden_until: null },
        stagingEnv,
      ),
    ).toBeNull();
  });

  test("production writes are not rewritten as hidden drafts", () => {
    const payload = { name_en: "Live item", active: true };
    expect(applyStagingDraftItemWrite(payload, {})).toEqual(payload);
    expect(
      stagingGuestVisibleWriteRefusal({ active: true, hidden_until: null }, {}),
    ).toBeNull();
  });

  test("staging publish stays out of the live guest menu", () => {
    expect(stagingPublishRefusal(stagingEnv)).toMatch(/publish/i);
    expect(stagingPublishRefusal({})).toBeNull();
  });

  test("a CLI preview host cannot write the live guest catalogue", () => {
    expect(
      assertStagingCatalogueTarget({
        hostname: "6b28046c3ad63cbf09291c79--nac-os.netlify.app",
        REACT_APP_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toEqual({ ok: false, reason: "production_database" });
    expect(
      applyStagingDraftItemWrite(
        { name_en: "Staging hidden plate", active: true },
        { hostname: "6b28046c3ad63cbf09291c79--nac-os.netlify.app" },
      ).active,
    ).toBe(false);
  });
});

import {
  STAGING_PROJECT_REF,
  assertHostedFrontendConfig,
  assertIsolatedRestaurantDatabaseUrl,
  assertMainSiteFrontendConfig,
  assertProductionIdentityUrl,
  assertStagingCredentialPair,
  assertStagingDatabaseUrl,
  assertStagingSupabaseUrl,
} from "./stagingTarget";

const STAGING_DIRECT = `postgresql://nac_restaurant_api:secret@db.${STAGING_PROJECT_REF}.supabase.co:5432/postgres`; // no-secrets-allow
const STAGING_POOLER = `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}:secret@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres`; // no-secrets-allow
const RETIRED_REF = "stfwvpnmguzbrkwqvmov";

test("the staging function rejects the production database and privileged roles", () => {
  expect(STAGING_PROJECT_REF).toBe("tilzbcxvaehcgygqdzkx");
  expect(assertStagingSupabaseUrl(`https://${RETIRED_REF}.supabase.co`).reason).toBe("retired_staging_project");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api.${RETIRED_REF}:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`, // no-secrets-allow
  ).reason).toBe("retired_staging_project");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`, // no-secrets-allow
  ).reason).toBe("database_host_forbidden");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}:secret@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`, // no-secrets-allow
  )).toEqual({ ok: true });
  expect(assertStagingDatabaseUrl("")).toEqual({ ok: false, reason: "database_missing" });
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@db.zeyhvjuraqnlbdycgrme.supabase.co:5432/postgres", // no-secrets-allow
  ).reason).toBe("production_database");
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@db.%7aeyhvjuraqnlbdycgrme.supabase.co:5432/postgres", // no-secrets-allow
  ).reason).toBe("production_database");
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api.%7aeyhvjuraqnlbdycgrme:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres", // no-secrets-allow
  ).reason).toBe("production_database");
  expect(assertStagingSupabaseUrl("https://%7aeyhvjuraqnlbdycgrme.supabase.co").reason).toBe("production_database");
  expect(assertStagingSupabaseUrl("https://stagingtestref.supabase.co").reason).toBe("supabase_project_forbidden");
  expect(assertStagingSupabaseUrl(`https://db.${STAGING_PROJECT_REF}.supabase.co`).reason).toBe("supabase_project_forbidden");
  expect(assertStagingSupabaseUrl(`http://${STAGING_PROJECT_REF}.supabase.co`).reason).toBe("supabase_project_forbidden");
  expect(assertStagingSupabaseUrl(`https://${STAGING_PROJECT_REF}.supabase.co`)).toEqual({ ok: true });
  expect(assertStagingSupabaseUrl(`https://${STAGING_PROJECT_REF}.supabase.co/rest/v1`)).toEqual({ ok: true });
  expect(assertStagingDatabaseUrl(
    "postgresql://postgres.stagingref:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres", // no-secrets-allow
  ).reason).toBe("database_role_forbidden");
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api.stagingref:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres", // no-secrets-allow
  ).reason).toBe("database_project_forbidden");
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@db.stagingtestref.supabase.co:5432/postgres", // no-secrets-allow
  ).reason).toBe("database_project_forbidden");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api:secret@db.${STAGING_PROJECT_REF}extra.supabase.co:5432/postgres`, // no-secrets-allow
  ).reason).toBe("database_project_forbidden");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}.extra:secret@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`, // no-secrets-allow
  ).reason).toBe("database_project_forbidden");
  expect(assertStagingDatabaseUrl(STAGING_DIRECT)).toEqual({ ok: true });
  expect(assertStagingDatabaseUrl(STAGING_POOLER)).toEqual({ ok: true });
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@127.0.0.1:5432/nac_journey", // no-secrets-allow
  ).reason).toBe("database_host_forbidden");
  expect(assertStagingDatabaseUrl(
    `postgresql://nac_restaurant_api:secret@${STAGING_PROJECT_REF}.supabase.co:5432/postgres`, // no-secrets-allow
  ).reason).toBe("database_project_forbidden");
});

test("a hosted restaurant page accepts only the staging project and no frontend secret", () => {
  expect(assertHostedFrontendConfig({})).toEqual({ ok: true, hosted: false });
  expect(assertHostedFrontendConfig({
    REACT_APP_RESTAURANT_HOSTED: "1",
    REACT_APP_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co`,
  })).toEqual({ ok: true, hosted: true });
  expect(assertHostedFrontendConfig({
    REACT_APP_RESTAURANT_HOSTED: "1",
    REACT_APP_SUPABASE_URL: "https://stagingtestref.supabase.co",
  }).reason).toBe("supabase_project_forbidden");
  expect(assertHostedFrontendConfig({
    REACT_APP_RESTAURANT_HOSTED: "1",
    REACT_APP_SUPABASE_URL: "https://zeyhvjuraqnlbdycgrme.supabase.co",
  }).reason).toBe("production_database");
  expect(assertHostedFrontendConfig({
    REACT_APP_SERVICE_ROLE_KEY: "present",
  }).reason).toBe("frontend_secret_forbidden");
  expect(assertHostedFrontendConfig({
    REACT_APP_RESTAURANT_DATABASE_URL: "postgresql://nac_restaurant_api:secret@127.0.0.1/postgres", // no-secrets-allow
  }).reason).toBe("frontend_secret_forbidden");
  expect(assertHostedFrontendConfig({
    REACT_APP_RESTAURANT_HOSTED: "1",
    REACT_APP_SUPABASE_URL: `https://${RETIRED_REF}.supabase.co`,
  }).reason).toBe("retired_staging_project");
  expect(assertStagingCredentialPair(
    STAGING_POOLER,
    `https://${STAGING_PROJECT_REF}.supabase.co`,
  )).toEqual({ ok: true });
  expect(assertStagingCredentialPair(
    `postgresql://nac_restaurant_api.${RETIRED_REF}:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`, // no-secrets-allow
    `https://${STAGING_PROJECT_REF}.supabase.co`,
  ).reason).toBe("retired_staging_project");
  expect(assertStagingCredentialPair(
    STAGING_POOLER,
    `https://${RETIRED_REF}.supabase.co`,
  ).reason).toBe("retired_staging_project");
});

test("the main-site workspace keeps business identity and refuses staging activity", () => {
  const isolated = "abcde12345abcde12345";
  expect(assertProductionIdentityUrl("https://zeyhvjuraqnlbdycgrme.supabase.co")).toEqual({ ok: true });
  expect(assertProductionIdentityUrl(`https://${STAGING_PROJECT_REF}.supabase.co`).reason).toBe("identity_project_forbidden");
  expect(assertMainSiteFrontendConfig({
    REACT_APP_RESTAURANT_MAIN_SITE: "1",
    REACT_APP_SUPABASE_URL: "https://zeyhvjuraqnlbdycgrme.supabase.co",
  })).toEqual({ ok: true, mainSite: true });
  expect(assertMainSiteFrontendConfig({
    REACT_APP_RESTAURANT_MAIN_SITE: "1",
    REACT_APP_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co`,
  }).reason).toBe("identity_project_forbidden");
  expect(assertMainSiteFrontendConfig({
    REACT_APP_RESTAURANT_MAIN_SITE: "1",
    REACT_APP_SUPABASE_URL: "https://zeyhvjuraqnlbdycgrme.supabase.co",
    REACT_APP_RESTAURANT_DATABASE_URL: "postgresql://nac_restaurant_api:secret@db.example.supabase.co/postgres", // no-secrets-allow
  }).reason).toBe("frontend_secret_forbidden");
  expect(assertIsolatedRestaurantDatabaseUrl(
    `postgresql://nac_restaurant_api:secret@db.${isolated}.supabase.co:5432/postgres`, // no-secrets-allow
    isolated,
  ).reason).toBe("database_project_forbidden");
  expect(assertIsolatedRestaurantDatabaseUrl(
    `postgresql://nac_restaurant_api.${STAGING_PROJECT_REF}:secret@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres`, // no-secrets-allow
    STAGING_PROJECT_REF,
  )).toEqual({ ok: true, projectRef: STAGING_PROJECT_REF });
  expect(assertIsolatedRestaurantDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@db.zeyhvjuraqnlbdycgrme.supabase.co:5432/postgres", // no-secrets-allow
    isolated,
  ).reason).toBe("production_database");
  expect(assertIsolatedRestaurantDatabaseUrl(
    `postgresql://postgres.${STAGING_PROJECT_REF}:secret@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres`, // no-secrets-allow
    STAGING_PROJECT_REF,
  ).reason).toBe("database_role_forbidden");
});

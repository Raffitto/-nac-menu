import { assertStagingDatabaseUrl } from "./stagingTarget";

test("the staging function rejects the production database and privileged roles", () => {
  expect(assertStagingDatabaseUrl("")).toEqual({ ok: false, reason: "database_missing" });
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@db.zeyhvjuraqnlbdycgrme.supabase.co:5432/postgres",
  ).reason).toBe("production_database");
  expect(assertStagingDatabaseUrl(
    "postgresql://postgres.stagingref:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
  ).reason).toBe("database_role_forbidden");
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api.stagingref:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
  )).toEqual({ ok: true });
  expect(assertStagingDatabaseUrl(
    "postgresql://nac_restaurant_api:secret@127.0.0.1:5432/nac_journey",
  ).reason).toBe("database_host_forbidden");
});

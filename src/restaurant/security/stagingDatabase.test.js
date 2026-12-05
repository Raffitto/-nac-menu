import fs from "fs";
import path from "path";

test("staging setup refuses production databases and hosted targets", () => {
  const procedure = fs.readFileSync(path.resolve("scripts/local-restaurant/staging-database.mjs"), "utf8");
  expect(procedure).toContain("nac_journey");
  expect(procedure).toContain("refusing protected database");
  expect(procedure).toContain("refusing hosted database");
  expect(procedure).toContain("nac_accept_staging_");
  const example = fs.readFileSync(path.resolve("staging/env.staging.example"), "utf8");
  expect(procedure).toContain("phase619-api-allowlist.sql");
  expect(example).toContain("REACT_APP_NAC_STAGING=1");
  expect(example).not.toContain("service_role");
  expect(fs.readFileSync(path.resolve("netlify.toml"), "utf8")).not.toContain("REACT_APP_NAC_STAGING");
  const replay = fs.readFileSync(path.resolve("scripts/local-restaurant/replay-migration-sequence.mjs"), "utf8");
  expect(replay).toContain("Refusing hosted target");
  expect(replay).toContain("Refusing --through");
  expect(replay).toContain("phase627-definer-execute.sql");
  expect(replay).toContain("nac_accept_");
  expect(procedure).toContain("phase627-definer-execute.sql");
  const hostedExample = fs.readFileSync(path.resolve("scripts/local-restaurant/hosted.env.example"), "utf8");
  expect(hostedExample).toContain("https://tilzbcxvaehcgygqdzkx.supabase.co");
  expect(hostedExample).toContain("nac_restaurant_api.tilzbcxvaehcgygqdzkx");
  expect(hostedExample).toContain("aws-1-ap-southeast-2.pooler.supabase.com");
  expect(hostedExample).not.toContain("stfwvpnmguzbrkwqvmov");
  expect(hostedExample).not.toMatch(/REACT_APP_[A-Z0-9_]*(DATABASE|SERVICE_ROLE|PASSWORD)/);
});

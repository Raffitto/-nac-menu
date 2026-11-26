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
});

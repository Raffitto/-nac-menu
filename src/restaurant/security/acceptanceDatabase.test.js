import fs from "fs";
import path from "path";

test("acceptance cleanup only accepts a named disposable database", () => {
  const source = fs.readFileSync(path.resolve("scripts/local-restaurant/acceptance-database.mjs"), "utf8");
  expect(source).toContain("nac_accept_");
  expect(source).toContain("nac_journey");
  expect(source).toContain("refusing protected database");
  expect(source).not.toContain("drop database if exists nac_journey");
});

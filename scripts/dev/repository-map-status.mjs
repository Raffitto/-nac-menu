#!/usr/bin/env node
/** Tell whether a change touches a path named in the repository map. Does not rebuild the map. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const map = fs.readFileSync("docs/engineering/REPOSITORY_MAP.md", "utf8");
const named = new Set();
for (const line of map.split("\n")) {
  if (!line.startsWith("|")) continue;
  for (const match of line.matchAll(/`([^`]+)`/g)) {
    const value = match[1];
    if (/^(src|scripts|supabase|staging)\//.test(value)) named.add(value);
  }
}

const changed = execFileSync("git", ["diff", "--name-only", "HEAD"], { encoding: "utf8" })
  .split("\n")
  .map((line) => line.trim())
  .filter(Boolean);

const interesting = changed.filter((file) => [...named].some((entry) => file === entry || file.startsWith(entry)));
if (!interesting.length) {
  process.stdout.write("Repository map: no listed entry point changed.\n");
  process.exit(0);
}
process.stdout.write("Repository map: review these listed paths if their role changed.\n");
interesting.forEach((file) => process.stdout.write(`- ${file}\n`));

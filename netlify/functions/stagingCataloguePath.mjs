import { writeFileSync } from "node:fs";
import catalogue from "../../src/catalogue/guest-menu-baseline-khobar.json" with { type: "json" };

const dest = "/tmp/nac-guest-menu.json";
writeFileSync(dest, JSON.stringify(catalogue));
process.env.RESTAURANT_CATALOGUE_PATH = dest;

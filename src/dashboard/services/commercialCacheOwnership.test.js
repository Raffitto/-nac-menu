import fs from "fs";
import path from "path";

const hookSrc = fs.readFileSync(path.join(__dirname, "../hooks/useLiveCommercialData.js"), "utf8");
const prefetchSrc = fs.readFileSync(path.join(__dirname, "dashboardPrefetch.js"), "utf8");
const comparisonSrc = fs.readFileSync(path.join(__dirname, "branchComparisonService.js"), "utf8");
const serviceSrc = fs.readFileSync(path.join(__dirname, "liveCommercialDataService.js"), "utf8");

describe("commercial cache ownership", () => {
  test("only the commercial snapshot service owns the commercial cache key", () => {
    expect(serviceSrc).toContain('["commercial", branchId, days, ...(options.endDate ? [options.endDate] : [])]');
    expect(hookSrc).not.toContain("cachedDashboardQuery");
    expect(prefetchSrc).not.toMatch(/cachedDashboardQuery\(\s*\["commercial"/);
    expect(comparisonSrc).not.toContain("cachedDashboardQuery");
    expect(hookSrc).toContain("fetchLiveCommercialSnapshot");
    expect(prefetchSrc).toContain("fetchLiveCommercialSnapshot");
  });
});

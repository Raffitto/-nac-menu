import fs from "fs";
import path from "path";

const adminSrc = fs.readFileSync(path.join(__dirname, "AdminDashboard.jsx"), "utf8");
const bootSrc = fs.readFileSync(path.join(__dirname, "components/AdminBootShell.jsx"), "utf8");
const chromeSrc = fs.readFileSync(path.join(__dirname, "components/AdminShellChrome.jsx"), "utf8");
const overviewSrc = fs.readFileSync(path.join(__dirname, "components/ExecutiveCommercialOverview.jsx"), "utf8");
const opsSrc = fs.readFileSync(path.join(__dirname, "views/OperationalDashboard.jsx"), "utf8");
const cssSrc = fs.readFileSync(path.join(__dirname, "theme/enterpriseDesignSystem.css"), "utf8");
const execCss = fs.readFileSync(path.join(__dirname, "styles/executive-commercial-overview.css"), "utf8");
const premiumCss = fs.readFileSync(path.join(__dirname, "styles/nac-premium-system.css"), "utf8");
const coverageSrc = fs.readFileSync(path.join(__dirname, "components/DataSourceCoverageSummary.jsx"), "utf8");

describe("Overview polish contracts", () => {
  test("admin shell theme is preference-driven and the header exposes a toggle", () => {
    expect(adminSrc).not.toContain('data-theme="dark"');
    expect(adminSrc).toContain("useAdminTheme");
    expect(bootSrc).not.toContain('data-theme="dark"');
    expect(chromeSrc).toContain("admin-theme-toggle");
    expect(chromeSrc).toContain("toggleTheme");
  });

  test("hero KPI grid is 2 / 3 / 3 columns and does not clip labels", () => {
    expect(cssSrc).toMatch(/\.nac-overview-kpis\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
    expect(cssSrc).toMatch(/@media \(max-width: 639px\)[\s\S]*\.nac-overview-kpis[\s\S]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(cssSrc).toContain("min-width: 0");
  });

  test("active period button uses a WCAG-safe pairing in both themes", () => {
    expect(execCss).toContain("#ffffff");
    expect(execCss).toContain("#243b40");
    expect(execCss).toContain("#d8c39e");
    expect(execCss).toContain("#0f1a1d");
    expect(premiumCss).not.toMatch(/\.nac-exec-window-btn\.is-active[\s\S]{0,80}#1b2a2e/);
    expect(execCss).toContain('.admin-shell[data-theme="light"] .nac-exec-window-btn');
    expect(execCss).toContain("#f1efe9");
    expect(execCss).toContain("#30484e");
  });

  test("settled Overview loading clears the subtitle and shimmer", () => {
    expect(overviewSrc).toContain("loading && !snapshot && !error");
    expect(overviewSrc).toContain("Loading completed-order performance");
  });

  test("manager Overview copy never shows raw table names or unavailable wastage zeros", () => {
    expect(overviewSrc).not.toContain("commerce_orders");
    expect(overviewSrc).toContain("Completed orders");
    expect(overviewSrc).toContain("Sales by order type");
    expect(overviewSrc).toContain("v3WasteRows");
    expect(overviewSrc).toContain("mapped entries");
    expect(overviewSrc).toContain("cost not mapped");
    expect(overviewSrc).not.toContain("wastageKpiMeta");
    expect(overviewSrc).not.toMatch(/BOH 0/);
    const chartSrc = fs.readFileSync(path.join(__dirname, "services/executiveChartData.js"), "utf8");
    expect(chartSrc).toContain("No connected wastage feed");
    expect(chartSrc).toContain("Awaiting wastage sync");
  });

  test("Overview does not stay blocked on BI skeletons before commercial data", () => {
    expect(opsSrc).toContain("ExecutiveCommercialOverview");
    expect(opsSrc).not.toMatch(/if \(loading && !data\) \{\s*return \(\s*<section className="nac-ops-dash">/);
  });

  test("network Overview commercial sales follow allowed branches instead of forcing Khobar", () => {
    expect(opsSrc).toContain("resolveOverviewCommercialBranch");
    expect(opsSrc).not.toMatch(/\["all", "network"\]\.includes\(filters\.branch\) \? "khobar"/);
  });

  test("coverage cards keep status, timestamps, and notes on separate lines", () => {
    expect(coverageSrc).toContain("nac-ent-coverage-item__status");
    expect(coverageSrc).toContain("nac-ent-coverage-item__meta");
    expect(coverageSrc).toContain("nac-ent-coverage-item__note");
    expect(cssSrc).toMatch(/\.nac-ent-coverage-item\s*\{[^}]*display:\s*flex/s);
    expect(cssSrc).toMatch(/\.nac-ent-coverage-item\s*\{[^}]*gap:/s);
  });
});

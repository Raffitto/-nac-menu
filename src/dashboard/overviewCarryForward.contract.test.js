import fs from "fs";
import path from "path";

const overviewSrc = fs.readFileSync(path.join(__dirname, "components/ExecutiveCommercialOverview.jsx"), "utf8");
const serviceCss = fs.readFileSync(path.join(__dirname, "../restaurant/service/service.css"), "utf8");
const invoiceCss = fs.readFileSync(path.join(__dirname, "../inventory/invoice-intake.css"), "utf8");

describe("Overview and carry-forward contracts", () => {
  test("wastage KPI treats mapped V3 counts, including verified zero, as available", () => {
    expect(overviewSrc).toContain("v3WasteRows != null");
    expect(overviewSrc).toContain("cost not mapped");
    expect(overviewSrc).toMatch(/v3WasteRows != null \? formatCountMetric\(v3WasteRows\)/);
    expect(overviewSrc).not.toMatch(/coverage\?\.wastage\?\.value == null \? " is-unavailable"/);
  });

  test("waiter mobile ticket actions stay in normal flow after the later sticky rule", () => {
    const stickyAt = serviceCss.lastIndexOf(".svc.svc-live .pos-ticket-foot {\n  position: sticky;");
    const mobileStaticAt = serviceCss.lastIndexOf(".svc.svc-live .pos-ticket-foot {\n    position: static;");
    expect(stickyAt).toBeGreaterThan(-1);
    expect(mobileStaticAt).toBeGreaterThan(stickyAt);
  });

  test("invoice intake light mode keeps dark ink on light cards and the 5-column header wraps by 1440px", () => {
    expect(invoiceCss).toContain('.admin-shell[data-theme="light"] .inv-page');
    expect(invoiceCss).toContain('.admin-shell[data-theme="light"] .inv-upload-card');
    expect(invoiceCss).toMatch(/@media \(max-width: 1440px\)[\s\S]*\.inv-header-form/);
  });
});

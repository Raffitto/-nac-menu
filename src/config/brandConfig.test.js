import { BRAND_CONFIG, brandCssVars, getBrandConfig } from "./brandConfig";
import { BRANDING_CONFIG } from "./brandingConfig";
import { COMPANY_CONFIG } from "./companyConfig";

describe("brandConfig", () => {
  test("keeps NAC identity and canonical VAT defaults", () => {
    const brand = getBrandConfig();
    expect(brand.tenantId).toBe(COMPANY_CONFIG.id);
    expect(brand.productName).toBe("NAC Hospitality OS");
    expect(brand.colors.teal).toBe("#30484e");
    expect(brand.colors.gold).toBe("#8f7a57");
    expect(brand.colors.canvas).toBe("#f9f9f7");
    expect(brand.vatRate).toBe(0.15);
    expect(brand.vatDivisor).toBe(1.15);
    expect(brand.logos.mark).toBe(BRANDING_CONFIG.logoPath);
  });

  test("exposes CSS variables without inventing a second palette", () => {
    const vars = brandCssVars();
    expect(vars["--nac-ent-teal"]).toBe(BRAND_CONFIG.colors.teal);
    expect(vars["--nac-ent-canvas"]).toBe("#f9f9f7");
  });

  test("lists current NAC branches as configuration, not hardcoded module copy", () => {
    expect(BRAND_CONFIG.branches.map((b) => b.id)).toEqual(["khobar", "riyadh", "jeddah", "hettin"]);
    expect(BRAND_CONFIG.reporting.departmentalWindow).toBe("monday_saturday");
  });
});

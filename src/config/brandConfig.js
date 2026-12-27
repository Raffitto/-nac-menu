/**
 * Brand configuration for NAC Hospitality OS.
 * Operational modules read tokens, copy, and defaults from here so a future
 * restaurant organization can be onboarded by configuration rather than rewrites.
 * Production tenancy is unchanged: this deployment remains a single NAC tenant.
 */

import { COMPANY_CONFIG } from "./companyConfig";
import { BRANDING_CONFIG } from "./brandingConfig";

export const BRAND_CONFIG = Object.freeze({
  tenantId: COMPANY_CONFIG.id,
  legalName: COMPANY_CONFIG.legalName,
  productName: COMPANY_CONFIG.productName,
  shortName: COMPANY_CONFIG.shortName,
  supportEmail: COMPANY_CONFIG.supportEmail,
  region: COMPANY_CONFIG.region,
  currency: COMPANY_CONFIG.currency,
  timezone: COMPANY_CONFIG.timezone,
  vatRate: 0.15,
  vatDivisor: 1.15,
  logos: Object.freeze({
    mark: BRANDING_CONFIG.logoPath,
    gold: "/brand/logo_gold.svg",
    favicon: "/favicon.ico",
  }),
  colors: Object.freeze({
    teal: "#30484e",
    tealMid: "#3d5c64",
    tealDeep: "#1b2a2e",
    gold: "#8f7a57",
    goldLight: "#d7bc8a",
    canvas: "#f9f9f7",
    surface: "#ffffff",
    ivory: "#f4f1ea",
    ink: "#1a282c",
    inkMuted: "#526368",
    hairline: "rgba(48, 72, 78, 0.14)",
  }),
  typography: Object.freeze({
    display: '"Josefin Sans", "Segoe UI", sans-serif',
    body: '"Segoe UI", "Helvetica Neue", ui-sans-serif, system-ui, sans-serif',
    arabic: '"Cairo", "Segoe UI", sans-serif',
  }),
  copy: Object.freeze({
    commandCenter: "Executive Command Center",
    unavailable: "Unavailable",
    verifiedZero: "Verified zero",
    liveStockInactive: "Live stock deductions are inactive.",
    salesBasis: "Completed orders only · Ex-VAT = net_sales / 1.15",
  }),
  reporting: Object.freeze({
    managementWeek: "sunday_saturday",
    departmentalWindow: "monday_saturday",
    bohSheets: 6,
    barSheets: 5,
  }),
  branches: Object.freeze([
    { id: "khobar", label: "Khobar" },
    { id: "riyadh", label: "Laysen Valley" },
    { id: "jeddah", label: "Jeddah" },
    { id: "hettin", label: "Hettin" },
  ]),
});

export function getBrandConfig() {
  return BRAND_CONFIG;
}

export function brandCssVars(config = BRAND_CONFIG) {
  return {
    "--nac-ent-teal": config.colors.teal,
    "--nac-ent-gold": config.colors.gold,
    "--nac-ent-canvas": config.colors.canvas,
    "--nac-ent-ink": config.colors.ink,
    "--nac-ent-display": config.typography.display,
    "--nac-ent-body": config.typography.body,
  };
}

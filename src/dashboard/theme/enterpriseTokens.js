/**
 * Enterprise design tokens. CSS custom properties in enterpriseDesignSystem.css
 * are the runtime source; this module is the JS contract for tests and charts.
 */

import { BRAND_CONFIG } from "../../config/brandConfig";

export const ENTERPRISE_TOKENS = Object.freeze({
  color: BRAND_CONFIG.colors,
  type: BRAND_CONFIG.typography,
  space: Object.freeze({
    1: 4,
    2: 8,
    3: 12,
    4: 16,
    5: 20,
    6: 24,
    8: 32,
  }),
  radius: Object.freeze({
    sm: 8,
    md: 12,
    lg: 16,
  }),
  chart: Object.freeze({
    sales: BRAND_CONFIG.colors.teal,
    covers: BRAND_CONFIG.colors.gold,
    wastage: "#9a5b13",
    unavailable: "#8a9699",
  }),
});

export function chartColor(kind) {
  return ENTERPRISE_TOKENS.chart[kind] || ENTERPRISE_TOKENS.color.teal;
}

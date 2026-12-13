import fs from "fs";
import path from "path";
import {
  CONTENT_SECURITY_POLICY,
  PRODUCTION_ENFORCED_POLICY,
  enforcedDevContentSecurityPolicy,
  policyAllowsUnsafeEval,
  policyAllowsUnsafeInline,
} from "./contentSecurityPolicy";

test("the report-only policy covers the shell without unsafe script permissions", () => {
  expect(policyAllowsUnsafeEval()).toBe(false);
  expect(policyAllowsUnsafeEval(enforcedDevContentSecurityPolicy())).toBe(false);
  expect(enforcedDevContentSecurityPolicy()).toContain("ws://127.0.0.1:4196");
  expect(enforcedDevContentSecurityPolicy()).toContain("script-src 'self' 'unsafe-inline'");
  expect(enforcedDevContentSecurityPolicy()).toContain("style-src 'self' 'unsafe-inline'");
  expect(policyAllowsUnsafeInline()).toBe(false);
  expect(PRODUCTION_ENFORCED_POLICY).toBe(CONTENT_SECURITY_POLICY);
  expect(policyAllowsUnsafeInline(PRODUCTION_ENFORCED_POLICY)).toBe(false);
  expect(policyAllowsUnsafeInline(enforcedDevContentSecurityPolicy())).toBe(true);
  expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'");
  expect(CONTENT_SECURITY_POLICY).toContain("http://127.0.0.1:4197");
  expect(CONTENT_SECURITY_POLICY).toContain("https://*.supabase.co");
  expect(CONTENT_SECURITY_POLICY).toContain("https://places.googleapis.com");
  const html = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf8");
  const netlify = fs.readFileSync(path.join(process.cwd(), "netlify.toml"), "utf8");
  const shell = fs.readFileSync(path.join(process.cwd(), "public/shell-boot.js"), "utf8");
  expect(html).toContain(CONTENT_SECURITY_POLICY);
  expect(html).not.toContain("unsafe-eval");
  expect(html).toContain("/shell-boot.js");
  expect(netlify).toContain(`Content-Security-Policy-Report-Only = "${CONTENT_SECURITY_POLICY}"`);
  expect(netlify).not.toMatch(/^\s*Content-Security-Policy =/m);
  const vite = fs.readFileSync(path.join(process.cwd(), "vite.config.mjs"), "utf8");
  expect(vite).toContain("nac-dev-csp");
  expect(vite).toContain("enforcedDevContentSecurityPolicy");
  expect(shell).toContain("__NAC_REVIEW_MODE__");
});

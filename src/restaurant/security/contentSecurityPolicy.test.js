import fs from "fs";
import path from "path";
import {
  CONTENT_SECURITY_POLICY,
  policyAllowsUnsafeEval,
  policyAllowsUnsafeInline,
} from "./contentSecurityPolicy";

test("the report-only policy covers the shell without unsafe script permissions", () => {
  expect(policyAllowsUnsafeEval()).toBe(false);
  expect(policyAllowsUnsafeInline()).toBe(false);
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
  expect(netlify).toContain(CONTENT_SECURITY_POLICY);
  expect(shell).toContain("__NAC_REVIEW_MODE__");
});

import { usesLiveAvailability } from "./menuAvailability";
import { PRODUCTION_PROJECT_REF, STAGING_PROJECT_REF } from "../lib/stagingCatalogueGuard";

const live = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const testUrl = `https://${STAGING_PROJECT_REF}.supabase.co`;

test("only the existing staff site targeting its production catalogue offers the live toggle", () => {
  expect(usesLiveAvailability("nac-os.netlify.app", live, false)).toBe(true);
  expect(usesLiveAvailability("nac-os.netlify.app", testUrl, false)).toBe(false);
  expect(usesLiveAvailability("nac-os.netlify.app", live, true)).toBe(false);
  expect(usesLiveAvailability("nac-os.netlify.app", "", false)).toBe(false);
  for (const host of ["localhost", "deploy-preview-96--nac-os.netlify.app", "nacmenu.netlify.app"]) {
    expect(usesLiveAvailability(host, live, false)).toBe(false);
    expect(usesLiveAvailability(host, testUrl, true)).toBe(false);
  }
});

import { apiSecurityHeaders, LOCAL_BROWSER_ORIGIN } from "./apiHeaders";

test("api responses refuse framing and do not reflect an unknown origin", () => {
  const headers = apiSecurityHeaders("");
  expect(headers["access-control-allow-origin"]).toBe(LOCAL_BROWSER_ORIGIN);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["cache-control"]).toBe("no-store");
  expect(headers["referrer-policy"]).toBe("no-referrer");
});
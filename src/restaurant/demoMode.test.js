import { demoBannerPrefix, isRestaurantDemo, isRestaurantDemoDatabase } from "./demoMode";

test("the demo query is explicit and does not enable the restaurant pilot", () => {
  expect(isRestaurantDemo("?demo=1")).toBe(true);
  expect(isRestaurantDemo("?restaurant-db=1")).toBe(false);
  expect(isRestaurantDemo("")).toBe(false);
  expect(isRestaurantDemoDatabase("?demo=1")).toBe(false);
  expect(isRestaurantDemoDatabase("?demo=1&restaurant-db=1")).toBe(true);
  expect(demoBannerPrefix()).toMatch(/DEMO MODE/);
  expect(demoBannerPrefix()).toMatch(/Pilot Mode stay off/);
});

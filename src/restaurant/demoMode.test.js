import { demoBannerPrefix, isRestaurantDemo, isRestaurantDemoDatabase, resolveRestaurantEntry } from "./demoMode";

test("the demo query is explicit and does not enable the restaurant pilot", () => {
  expect(isRestaurantDemo("?demo=1", "127.0.0.1")).toBe(true);
  expect(isRestaurantDemo("?demo=1", "nac-os.netlify.app")).toBe(false);
  expect(isRestaurantDemo("?demo=1", "nacmenu.netlify.app")).toBe(false);
  expect(isRestaurantDemo("?restaurant-db=1", "127.0.0.1")).toBe(false);
  expect(isRestaurantDemo("", "127.0.0.1")).toBe(false);
  expect(isRestaurantDemoDatabase("?demo=1", "127.0.0.1")).toBe(false);
  expect(isRestaurantDemoDatabase("?demo=1&restaurant-db=1", "127.0.0.1")).toBe(true);
  expect(isRestaurantDemoDatabase("?demo=1&restaurant-db=1", "nac-os.netlify.app")).toBe(false);
  expect(demoBannerPrefix()).toMatch(/DEMO MODE/);
  expect(demoBannerPrefix()).toMatch(/Pilot Mode stay off/);
});

test("production hosts keep the existing website when restaurant queries are present", () => {
  expect(resolveRestaurantEntry({ search: "", hostname: "nacmenu.netlify.app" })).toMatchObject({ surface: "platform", reason: "platform" });
  expect(resolveRestaurantEntry({ search: "demo=1&restaurant-db=1", hostname: "nac-os.netlify.app" })).toMatchObject({ surface: "platform", reason: "restaurant_closed" });
  expect(resolveRestaurantEntry({ search: "restaurant-db=1", hostname: "nac-os.netlify.app", restaurantPilot: false })).toMatchObject({ surface: "platform", reason: "restaurant_closed" });
  expect(resolveRestaurantEntry({ search: "demo=1&restaurant-db=1", hostname: "127.0.0.1" })).toMatchObject({ surface: "restaurant", reason: "local_demo", database: true });
  expect(resolveRestaurantEntry({ search: "restaurant-db=1", hostname: "nac-os.netlify.app", restaurantPilot: true })).toMatchObject({ surface: "platform", reason: "restaurant_closed" });
  expect(resolveRestaurantEntry({ search: "restaurant-db=1", hostname: "127.0.0.1", restaurantPilot: true })).toMatchObject({ surface: "restaurant", reason: "pilot", database: true });
});

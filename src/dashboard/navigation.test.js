import fs from "fs";
import path from "path";
import { restaurantAdminSectionEnabled } from "../restaurant/adminSection";
import {
  shellNavItems,
  INTELLIGENCE_NAV_COMMANDS,
  INTELLIGENCE_SECONDARY_TABS,
  INTELLIGENCE_TAB_ALIASES,
  INTELLIGENCE_TABS,
  NAV_ITEMS,
  adminViewFromLocation,
  isScrollableView,
  navIdFromLegacyView,
  normalizeIntelligenceTabId,
  resolveIntelligenceDestination,
} from "./navigation";

describe("intelligence navigation", () => {
  test("exposes five primary manager-facing tabs including Knowledge", () => {
    expect(INTELLIGENCE_TABS.map((tab) => tab.id)).toEqual([
      "ask",
      "operations",
      "commercial",
      "market",
      "knowledge",
    ]);
  });

  test("normalizeIntelligenceTabId maps legacy aliases to new primaries", () => {
    expect(normalizeIntelligenceTabId("ai")).toBe("ask");
    expect(normalizeIntelligenceTabId("executive")).toBe("operations");
    expect(normalizeIntelligenceTabId("restaurant")).toBe("operations");
    expect(normalizeIntelligenceTabId("sales")).toBe("commercial");
    expect(normalizeIntelligenceTabId("imports")).toBe("commercial");
    expect(normalizeIntelligenceTabId("menu")).toBe("commercial");
    expect(normalizeIntelligenceTabId("visual")).toBe("market");
    expect(normalizeIntelligenceTabId("competitive")).toBe("market");
    expect(normalizeIntelligenceTabId("predictive")).toBe("ask");
  });

  test("normalizeIntelligenceTabId preserves new primary tabs", () => {
    expect(normalizeIntelligenceTabId("operations")).toBe("operations");
    expect(normalizeIntelligenceTabId("commercial")).toBe("commercial");
    expect(normalizeIntelligenceTabId("market")).toBe("market");
    expect(normalizeIntelligenceTabId("ask")).toBe("ask");
    expect(normalizeIntelligenceTabId("knowledge")).toBe("knowledge");
    expect(normalizeIntelligenceTabId("vault")).toBe("knowledge");
  });

  test("defaults empty tab to ask", () => {
    expect(normalizeIntelligenceTabId("")).toBe("ask");
    expect(normalizeIntelligenceTabId(null)).toBe("ask");
  });

  test("resolveIntelligenceDestination maps old modules to secondary views", () => {
    expect(resolveIntelligenceDestination("executive")).toEqual({
      primary: "operations",
      secondary: "overview",
    });
    expect(resolveIntelligenceDestination("restaurant")).toEqual({
      primary: "operations",
      secondary: "staff",
    });
    expect(resolveIntelligenceDestination("sales")).toEqual({
      primary: "commercial",
      secondary: "sales",
    });
    expect(resolveIntelligenceDestination("menu")).toEqual({
      primary: "commercial",
      secondary: "menu",
    });
    expect(resolveIntelligenceDestination("visual")).toEqual({
      primary: "market",
      secondary: "visual",
    });
    expect(resolveIntelligenceDestination("competitive")).toEqual({
      primary: "market",
      secondary: "competitors",
    });
  });

  test("secondary taxonomy matches suggested structure", () => {
    expect(INTELLIGENCE_SECONDARY_TABS.operations.map((t) => t.id)).toEqual([
      "overview",
      "staff",
      "diagnostics",
    ]);
    expect(INTELLIGENCE_SECONDARY_TABS.commercial.map((t) => t.id)).toEqual([
      "sales",
      "menu",
    ]);
    expect(INTELLIGENCE_SECONDARY_TABS.market.map((t) => t.id)).toEqual([
      "visual",
      "competitors",
    ]);
  });

  test("command palette covers primary destinations and useful shortcuts", () => {
    const labels = INTELLIGENCE_NAV_COMMANDS.map((cmd) => cmd.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Go to Ask NAC",
        "Go to Operations",
        "Go to Commercial",
        "Go to Market",
        "Go to Knowledge",
        "Go to Sales",
        "Go to Menu",
        "Go to Competitors",
      ]),
    );
    expect(labels.some((label) => /Command Center/i.test(label))).toBe(false);
  });

  test("alias map covers legacy module ids", () => {
    expect(INTELLIGENCE_TAB_ALIASES.executive).toBe("operations");
    expect(INTELLIGENCE_TAB_ALIASES.sales).toBe("commercial");
    expect(INTELLIGENCE_TAB_ALIASES.competitive).toBe("market");
  });
});

describe("NAC OS Restaurant navigation", () => {
  test("keeps Restaurant out of the production shell and inside the local shell", () => {
    expect(restaurantAdminSectionEnabled({ nodeEnv: "production", hostname: "nac-os.netlify.app" })).toBe(false);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "development", netlify: "true", hostname: "127.0.0.1" })).toBe(false);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "development", hosted: "1", hostname: "127.0.0.1" })).toBe(false);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "development", hostname: "127.0.0.1" })).toBe(true);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "production", staging: "1", hostname: "staging.nac.example" })).toBe(true);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "production", staging: "1", hostname: "nac-os.netlify.app" })).toBe(false);
    expect(restaurantAdminSectionEnabled({ nodeEnv: "production", staging: "1", hostname: "nacmenu.netlify.app" })).toBe(false);
    expect(restaurantAdminSectionEnabled({
      nodeEnv: "production",
      mainSite: "1",
      hostname: "nac-os.netlify.app",
    })).toBe(true);
    expect(restaurantAdminSectionEnabled({
      nodeEnv: "production",
      mainSite: "1",
      hostname: "6af62053f1b751f9a24c017d--nac-os.netlify.app",
    })).toBe(true);
    expect(restaurantAdminSectionEnabled({
      nodeEnv: "production",
      mainSite: "1",
      hostname: "nacmenu.netlify.app",
    })).toBe(false);
    expect(restaurantAdminSectionEnabled({
      nodeEnv: "production",
      mainSite: "1",
      hostname: "notnac-os.netlify.app",
    })).toBe(false);
    expect(shellNavItems().map((item) => item.id)).not.toContain("restaurant");
    const local = shellNavItems({ restaurantSection: true }).map((item) => item.id);
    expect(local).toContain("restaurant");
    expect(local.indexOf("restaurant")).toBe(local.indexOf("menu") + 1);
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      "overview", "intelligence", "reviews", "reports", "weekly-reports", "finance", "print-center", "menu", "food-bible", "inventory", "branches", "settings",
    ]);
    window.history.replaceState({}, "", "/?view=restaurant");
    expect(adminViewFromLocation()).toBe("overview");
    expect(adminViewFromLocation("overview", { restaurantSection: true })).toBe("restaurant");
    window.history.replaceState({}, "", "/");
    const admin = fs.readFileSync(path.resolve("src/dashboard/AdminDashboard.jsx"), "utf8");
    const navigation = fs.readFileSync(path.resolve("src/dashboard/navigation.js"), "utf8");
    expect(navigation).toContain("Restaurant · development/test");
    expect(admin).not.toContain('href="/?restaurant-db=1"');
    expect(admin).not.toContain("RestaurantPilotLink");
  });
});

describe("NAC OS Reports navigation", () => {
  test("exposes Reports as a primary nav item", () => {
    expect(NAV_ITEMS.map((item) => item.id)).toContain("reports");
    expect(NAV_ITEMS.find((item) => item.id === "reports").label).toBe("Reports");
    expect(navIdFromLegacyView("export-center")).toBe("reports");
    expect(isScrollableView("reports")).toBe(true);
  });
});

describe("NAC OS Inventory navigation", () => {
  test("exposes Inventory as a primary nav item after Food Bible", () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(ids).toContain("inventory");
    expect(NAV_ITEMS.find((item) => item.id === "inventory").label).toBe("Inventory");
    expect(ids.indexOf("inventory")).toBe(ids.indexOf("food-bible") + 1);
    expect(navIdFromLegacyView("inventory")).toBe("inventory");
    expect(isScrollableView("inventory")).toBe(true);
  });

  test("reads Inventory from the admin view query", () => {
    window.history.replaceState({}, "", "/?view=inventory");
    expect(adminViewFromLocation()).toBe("inventory");
    window.history.replaceState({}, "", "/");
    expect(adminViewFromLocation()).toBe("overview");
  });
});

describe("NAC OS Menu Manager navigation", () => {
  test("reads the Menu Manager view from the query after sign-in", () => {
    window.history.replaceState({}, "", "/?view=menu");
    expect(adminViewFromLocation()).toBe("menu");
    const admin = fs.readFileSync(path.resolve("src/dashboard/AdminDashboard.jsx"), "utf8");
    expect(admin).toContain("assignmentPending");
    expect(admin).toMatch(/if \(rbac\.profile\?\.assignmentPending\) return;/);
    expect(admin).toContain('data-testid="mobile-menu-manager"');
    expect(admin).toContain('data-testid="mobile-nac-ai"');
    expect(admin.indexOf('data-testid="mobile-menu-manager"')).toBeLessThan(
      admin.indexOf('data-testid="mobile-nac-ai"'),
    );
    expect(admin).toMatch(/canAccessNav\("menu"\)[\s\S]*mobile-menu-manager/);
    window.history.replaceState({}, "", "/");
  });
});

describe("NAC OS Food Bible navigation", () => {
  test("exposes Food Bible as a primary nav item", () => {
    expect(NAV_ITEMS.map((item) => item.id)).toContain("food-bible");
    expect(NAV_ITEMS.find((item) => item.id === "food-bible").label).toBe("Food Bible");
    expect(navIdFromLegacyView("recipes")).toBe("food-bible");
    expect(isScrollableView("food-bible")).toBe(true);
  });

  test("reads Food Bible from the admin view query", () => {
    window.history.replaceState({}, "", "/?view=food-bible");
    expect(adminViewFromLocation()).toBe("food-bible");
    window.history.replaceState({}, "", "/?view=recipes");
    expect(adminViewFromLocation()).toBe("food-bible");
    window.history.replaceState({}, "", "/");
    expect(adminViewFromLocation()).toBe("overview");
  });
});

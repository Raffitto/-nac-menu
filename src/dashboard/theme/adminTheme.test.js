import {
  ADMIN_THEME_STORAGE_KEY,
  persistAdminTheme,
  readStoredAdminTheme,
  resolveAdminTheme,
} from "./adminTheme";

describe("adminTheme", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query.includes("prefers-color-scheme: dark") ? false : false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
  });

  test("falls back to prefers-color-scheme when nothing is saved", () => {
    expect(resolveAdminTheme()).toBe("light");
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query.includes("prefers-color-scheme: dark"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    expect(resolveAdminTheme()).toBe("dark");
  });

  test("saved localStorage preference wins over the system scheme", () => {
    persistAdminTheme("dark");
    expect(readStoredAdminTheme()).toBe("dark");
    expect(window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe("dark");
    window.matchMedia = jest.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    expect(resolveAdminTheme()).toBe("dark");
  });
});

import {
  PLATFORM_MODES,
  normalizePlatformMode,
  getPlatformMode,
  isAdminPlatformMode,
  isPublicPlatformMode,
  resolveRootAppKind,
} from "./platformMode";
import { detectReviewQrMode } from "./reviewPortalParams";

describe("platform mode normalization", () => {
  test("missing env defaults to public mode", () => {
    expect(normalizePlatformMode(undefined)).toBe(PLATFORM_MODES.PUBLIC);
    expect(normalizePlatformMode("")).toBe(PLATFORM_MODES.PUBLIC);
  });

  test("invalid env defaults to public mode", () => {
    expect(normalizePlatformMode("staging")).toBe(PLATFORM_MODES.PUBLIC);
    expect(normalizePlatformMode("administrator")).toBe(PLATFORM_MODES.PUBLIC);
    expect(normalizePlatformMode(" adminx")).toBe(PLATFORM_MODES.PUBLIC);
  });

  test("admin mode accepts case-insensitive admin", () => {
    expect(normalizePlatformMode("admin")).toBe(PLATFORM_MODES.ADMIN);
    expect(normalizePlatformMode("ADMIN")).toBe(PLATFORM_MODES.ADMIN);
    expect(normalizePlatformMode(" admin ")).toBe(PLATFORM_MODES.ADMIN);
  });

  test("explicit public mode stays public", () => {
    expect(normalizePlatformMode("public")).toBe(PLATFORM_MODES.PUBLIC);
    expect(normalizePlatformMode("PUBLIC")).toBe(PLATFORM_MODES.PUBLIC);
  });
});

describe("platform mode helpers", () => {
  const original = process.env.REACT_APP_PLATFORM_MODE;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.REACT_APP_PLATFORM_MODE;
    } else {
      process.env.REACT_APP_PLATFORM_MODE = original;
    }
  });

  test("getPlatformMode reflects env at build time", () => {
    delete process.env.REACT_APP_PLATFORM_MODE;
    expect(getPlatformMode()).toBe(PLATFORM_MODES.PUBLIC);
    process.env.REACT_APP_PLATFORM_MODE = "admin";
    expect(getPlatformMode()).toBe(PLATFORM_MODES.ADMIN);
  });

  test("isAdminPlatformMode and isPublicPlatformMode are mutually exclusive", () => {
    process.env.REACT_APP_PLATFORM_MODE = "admin";
    expect(isAdminPlatformMode()).toBe(true);
    expect(isPublicPlatformMode()).toBe(false);
    process.env.REACT_APP_PLATFORM_MODE = "public";
    expect(isAdminPlatformMode()).toBe(false);
    expect(isPublicPlatformMode()).toBe(true);
  });
});

describe("resolveRootAppKind routing", () => {
  test("Hettin QR review works while its guest menu remains closed", () => {
    expect(resolveRootAppKind({ pathname: "/hettin", platformMode: "public" })).toBe("branch-unavailable");
    expect(resolveRootAppKind({ pathname: "/hettin/", platformMode: "public" })).toBe("branch-unavailable");
    expect(resolveRootAppKind({ pathname: "/hettin", isReviewQr: true, platformMode: "public" })).toBe("review");
  });
  test("public mode default is guest menu at root", () => {
    expect(resolveRootAppKind({ pathname: "/", platformMode: "public" })).toBe("public-menu");
    expect(resolveRootAppKind({ pathname: "/", platformMode: undefined })).toBe("public-menu");
  });

  test("admin mode default is NAC OS dashboard at root", () => {
    expect(resolveRootAppKind({ pathname: "/", platformMode: "admin" })).toBe("admin");
  });

  test("a recovery code on the reset page opens the reset form, not the dashboard", () => {
    expect(resolveRootAppKind({
      pathname: "/reset-password",
      search: "?code=recovery-code",
      platformMode: "admin",
    })).toBe("reset-password");
    expect(resolveRootAppKind({
      pathname: "/",
      search: "?error=access_denied&error_code=otp_expired",
      platformMode: "admin",
    })).toBe("reset-password");
    expect(resolveRootAppKind({
      pathname: "/",
      search: "?code=recovery-code&type=recovery",
      platformMode: "admin",
    })).toBe("reset-password");
    expect(resolveRootAppKind({ pathname: "/", platformMode: "admin" })).toBe("admin");
  });

  test("Google Drive OAuth callback on / stays on the admin dashboard", () => {
    expect(resolveRootAppKind({
      pathname: "/",
      search: "?state=raffiazarian2%40gmail.com&code=4/0AeanS0example&scope=https://www.googleapis.com/auth/drive.readonly",
      platformMode: "admin",
    })).toBe("admin");
    expect(resolveRootAppKind({
      pathname: "/",
      search: "?error=access_denied&state=raffiazarian2%40gmail.com",
      platformMode: "admin",
    })).toBe("admin");
  });

  test("/reset-password stays the reset form in admin and public modes", () => {
    expect(resolveRootAppKind({ pathname: "/reset-password", platformMode: "admin" })).toBe(
      "reset-password",
    );
    expect(resolveRootAppKind({ pathname: "/reset-password", platformMode: "public" })).toBe(
      "reset-password",
    );
  });

  test("review QR routes take priority over admin platform mode", () => {
    expect(
      resolveRootAppKind({
        pathname: "/",
        platformMode: "admin",
        isReviewQr: true,
      }),
    ).toBe("review");
  });

  test("review QR detection unchanged for staff query params", () => {
    expect(detectReviewQrMode("?s=Alex&role=waiter&store=Khobar", "nacos.netlify.app")).toBe(true);
    expect(detectReviewQrMode("", "nac-khobar-reviews.netlify.app")).toBe(true);
    expect(detectReviewQrMode("", "nacmenu.netlify.app")).toBe(false);
  });

  test("leaderboard route unaffected", () => {
    expect(resolveRootAppKind({ pathname: "/leaderboard", platformMode: "admin" })).toBe(
      "leaderboard",
    );
  });

  test("inventory route is isolated from public and admin roots", () => {
    expect(resolveRootAppKind({ pathname: "/inventory", platformMode: "admin" })).toBe(
      "inventory",
    );
    expect(resolveRootAppKind({ pathname: "/inventory/", platformMode: "public" })).toBe(
      "inventory",
    );
  });

  test("review QR detection still takes priority over inventory route", () => {
    expect(resolveRootAppKind({
      pathname: "/inventory",
      platformMode: "admin",
      isReviewQr: true,
    })).toBe("review");
  });
});

describe("RBAC compatibility in admin mode", () => {
  test("admin platform mode does not alter RBAC resolution path", () => {
    process.env.REACT_APP_PLATFORM_MODE = "admin";
    expect(isAdminPlatformMode()).toBe(true);
    expect(resolveRootAppKind({ pathname: "/", platformMode: getPlatformMode() })).toBe("admin");
  });
});

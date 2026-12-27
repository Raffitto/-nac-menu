import {
  DRIVE_OAUTH_PENDING_KEY,
  clearDriveOAuthPending,
  hasPendingDriveOAuth,
  isDriveOAuthCallback,
  markDriveOAuthPending,
  parseDriveOAuthCallback,
  readDriveOAuthPending,
} from "./driveOAuthCallback";

const DRIVE_CALLBACK_SEARCH =
  "?state=raffiazarian2%40gmail.com&code=4/0AeanS0example&scope=https://www.googleapis.com/auth/drive.readonly";

describe("drive OAuth callback detection", () => {
  afterEach(() => {
    clearDriveOAuthPending();
    window.sessionStorage.clear();
  });

  test("Google Drive OAuth callback on / is a Drive callback, not recovery", () => {
    expect(
      isDriveOAuthCallback({
        pathname: "/",
        search: DRIVE_CALLBACK_SEARCH,
        hasPending: false,
      }),
    ).toBe(true);
    expect(parseDriveOAuthCallback({ search: DRIVE_CALLBACK_SEARCH })).toEqual({
      code: "4/0AeanS0example",
      error: "",
      errorDescription: "",
      state: "raffiazarian2@gmail.com",
      scope: "https://www.googleapis.com/auth/drive.readonly",
    });
  });

  test("cancelled Drive OAuth on / is a Drive callback", () => {
    expect(
      isDriveOAuthCallback({
        pathname: "/",
        search: "?error=access_denied&state=raffiazarian2%40gmail.com",
        hasPending: false,
      }),
    ).toBe(true);
  });

  test("pending marker treats a bare code on / as a Drive callback", () => {
    expect(
      isDriveOAuthCallback({
        pathname: "/",
        search: "?code=4/0AeanS0example",
        hasPending: true,
      }),
    ).toBe(true);
  });

  test("reset-password path is never treated as a Drive callback", () => {
    expect(
      isDriveOAuthCallback({
        pathname: "/reset-password",
        search: DRIVE_CALLBACK_SEARCH,
        hasPending: true,
      }),
    ).toBe(false);
  });

  test("ordinary root query without code or error is not a Drive callback", () => {
    expect(isDriveOAuthCallback({ pathname: "/", search: "?view=weekly-reports" })).toBe(false);
  });
});

describe("drive OAuth pending marker", () => {
  afterEach(() => {
    clearDriveOAuthPending();
    window.sessionStorage.clear();
    jest.restoreAllMocks();
  });

  test("stores returnView, startedAt, and origin in sessionStorage", () => {
    markDriveOAuthPending({ returnView: "weekly-reports" });
    const pending = readDriveOAuthPending();
    expect(pending.returnView).toBe("weekly-reports");
    expect(pending.origin).toBe(window.location.origin);
    expect(typeof pending.startedAt).toBe("number");
    expect(hasPendingDriveOAuth()).toBe(true);
    expect(window.sessionStorage.getItem(DRIVE_OAUTH_PENDING_KEY)).toContain("weekly-reports");
  });

  test("restores overview and intelligence return views", () => {
    markDriveOAuthPending({ returnView: "overview" });
    expect(readDriveOAuthPending().returnView).toBe("overview");
    markDriveOAuthPending({ returnView: "intelligence" });
    expect(readDriveOAuthPending().returnView).toBe("intelligence");
  });

  test("expires after 15 minutes and clear removes the marker", () => {
    const now = 1_700_000_000_000;
    jest.spyOn(Date, "now").mockReturnValue(now);
    markDriveOAuthPending({ returnView: "weekly-reports" });
    Date.now.mockReturnValue(now + 15 * 60 * 1000 + 1);
    expect(readDriveOAuthPending()).toBeNull();
    expect(hasPendingDriveOAuth()).toBe(false);

    Date.now.mockReturnValue(now);
    markDriveOAuthPending({ returnView: "overview" });
    clearDriveOAuthPending();
    expect(readDriveOAuthPending()).toBeNull();
    expect(hasPendingDriveOAuth()).toBe(false);
  });

  test("sessionStorage failures stay safe", () => {
    const getItem = jest.spyOn(window.sessionStorage.__proto__, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readDriveOAuthPending()).toBeNull();
    expect(hasPendingDriveOAuth()).toBe(false);
    getItem.mockRestore();

    const setItem = jest.spyOn(window.sessionStorage.__proto__, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => markDriveOAuthPending({ returnView: "overview" })).not.toThrow();
    setItem.mockRestore();
  });
});

import {
  getPasswordResetRedirectUrl,
  PRODUCTION_PASSWORD_RESET_URL,
  STAGING_PASSWORD_RESET_URL,
  SUPABASE_AUTH_REDIRECT_ALLOWLIST,
  passwordsMatch,
  readRecoveryCallback,
  sendPasswordRecovery,
} from "./passwordRecovery";

describe("password recovery redirects", () => {
  const originalEnv = process.env.REACT_APP_AUTH_RESET_URL;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.REACT_APP_AUTH_RESET_URL;
    } else {
      process.env.REACT_APP_AUTH_RESET_URL = originalEnv;
    }
  });

  test("allowlist includes localhost and production Netlify reset paths", () => {
    expect(SUPABASE_AUTH_REDIRECT_ALLOWLIST).toEqual(
      expect.arrayContaining([
        "http://localhost:3000/reset-password",
        PRODUCTION_PASSWORD_RESET_URL,
        "https://nacmenu.netlify.app/reset-password",
        "https://nac-khobar-reviews.netlify.app/reset-password",
      ]),
    );
  });

  test("uses explicit env override when set", () => {
    process.env.REACT_APP_AUTH_RESET_URL = "https://nacmenu.netlify.app/reset-password";
    expect(getPasswordResetRedirectUrl()).toBe("https://nacmenu.netlify.app/reset-password");
  });

  test("staging uses its own reset page instead of production", () => {
    delete process.env.REACT_APP_AUTH_RESET_URL;
    const origin = window.location.origin;
    Object.defineProperty(window, "location", {
      value: { ...window.location, origin: "https://nac-os-staging.netlify.app" },
      writable: true,
    });
    expect(getPasswordResetRedirectUrl()).toBe(STAGING_PASSWORD_RESET_URL);
    Object.defineProperty(window, "location", {
      value: { ...window.location, origin },
      writable: true,
    });
  });

  test("production host still uses the production reset page", () => {
    delete process.env.REACT_APP_AUTH_RESET_URL;
    const origin = window.location.origin;
    Object.defineProperty(window, "location", {
      value: { ...window.location, origin: "https://nac-os.netlify.app" },
      writable: true,
    });
    expect(getPasswordResetRedirectUrl()).toBe(PRODUCTION_PASSWORD_RESET_URL);
    Object.defineProperty(window, "location", {
      value: { ...window.location, origin },
      writable: true,
    });
  });
});

describe("password recovery hardening", () => {
  const originalEnv = process.env.REACT_APP_AUTH_RESET_URL;
  afterEach(() => {
    if (originalEnv === undefined) delete process.env.REACT_APP_AUTH_RESET_URL;
    else process.env.REACT_APP_AUTH_RESET_URL = originalEnv;
  });

  test("an override outside the allowlist is ignored", () => {
    for (const bad of ["https://evil.example/reset-password", "http://nac-os.netlify.app/reset-password", "javascript:alert(1)"]) {
      process.env.REACT_APP_AUTH_RESET_URL = bad;
      expect(SUPABASE_AUTH_REDIRECT_ALLOWLIST).toContain(getPasswordResetRedirectUrl());
    }
  });

  test("an unknown browser origin never becomes the redirect", () => {
    delete process.env.REACT_APP_AUTH_RESET_URL;
    const origin = window.location.origin;
    Object.defineProperty(window, "location", {
      value: { ...window.location, origin: "https://deploy-preview-1--other.netlify.app" },
      writable: true,
    });
    expect(SUPABASE_AUTH_REDIRECT_ALLOWLIST).toContain(getPasswordResetRedirectUrl());
    Object.defineProperty(window, "location", { value: { ...window.location, origin }, writable: true });
  });

  test("sendPasswordRecovery does not log the email address", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    await sendPasswordRecovery("someone@example.com");
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("someone@example.com");
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("password recovery callbacks", () => {
  afterEach(() => {
    window.sessionStorage.clear();
  });

  test("recognizes the PKCE code, hash recovery, token hash, and expired link", () => {
    expect(readRecoveryCallback({ pathname: "/reset-password", search: "?code=abc" }).isRecovery).toBe(true);
    expect(readRecoveryCallback({ hash: "#access_token=a&refresh_token=b&type=recovery" }).type).toBe("recovery");
    expect(readRecoveryCallback({ search: "?token_hash=abc&type=recovery" }).tokenHash).toBe("abc");
    expect(readRecoveryCallback({ pathname: "/reset-password", search: "?error=access_denied&error_code=otp_expired" }).expired).toBe(true);
    expect(readRecoveryCallback({ search: "" }).isRecovery).toBe(false);
  });

  test("Google Drive OAuth callback on / is not password recovery", () => {
    const callback = readRecoveryCallback({
      pathname: "/",
      search: "?state=raffiazarian2%40gmail.com&code=4/0AeanS0example&scope=https://www.googleapis.com/auth/drive.readonly",
    });
    expect(callback.isRecovery).toBe(false);
    expect(callback.expired).toBe(false);
    expect(callback.code).toBe("");
  });

  test("cancelled Drive OAuth on / is not an expired recovery link", () => {
    const callback = readRecoveryCallback({
      pathname: "/",
      search: "?error=access_denied&state=raffiazarian2%40gmail.com",
    });
    expect(callback.isRecovery).toBe(false);
    expect(callback.expired).toBe(false);
  });

  test("bare access_denied on / is not an expired recovery link", () => {
    const callback = readRecoveryCallback({
      pathname: "/",
      search: "?error=access_denied",
    });
    expect(callback.isRecovery).toBe(false);
    expect(callback.expired).toBe(false);
  });

  test("genuine Supabase recovery callbacks remain recovery", () => {
    expect(readRecoveryCallback({ pathname: "/reset-password", search: "?code=abc" }).isRecovery).toBe(true);
    expect(
      readRecoveryCallback({
        pathname: "/reset-password",
        search: "?error=access_denied&error_code=otp_expired",
      }),
    ).toEqual(expect.objectContaining({ isRecovery: true, expired: true }));
    expect(readRecoveryCallback({ search: "?token_hash=abc&type=recovery" }).isRecovery).toBe(true);
    expect(
      readRecoveryCallback({ hash: "#access_token=a&refresh_token=b&type=recovery" }).isRecovery,
    ).toBe(true);
  });
});

describe("password recovery validation", () => {
  test("passwordsMatch requires identical non-empty strings", () => {
    expect(passwordsMatch("secret123", "secret123")).toBe(true);
    expect(passwordsMatch("secret123", "secret124")).toBe(false);
    expect(passwordsMatch("", "")).toBe(false);
  });
});

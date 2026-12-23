import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const configKey = vi.fn();
const logWarn = vi.fn();

vi.mock("@warlock.js/core", () => ({
  config: { key: (...args: unknown[]) => configKey(...args) },
}));

vi.mock("@warlock.js/logger", () => ({
  log: { warn: (...args: unknown[]) => logWarn(...args) },
}));

import { NO_EXPIRATION } from "../contracts/types";
import {
  authConfig,
  DEFAULT_CONFLICT_RETRY_ATTEMPTS,
  DEFAULT_CONFLICT_RETRY_INITIAL_DELAY_MS,
  DEFAULT_CONFLICT_RETRY_MAX_DELAY_MS,
} from "./auth-config";

beforeEach(() => {
  vi.clearAllMocks();
  configKey.mockReturnValue(undefined);
});

describe("authConfig resolver", () => {
  it("prefers the new accessToken.* / refreshToken.* key", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.accessToken.secret" ? "new-secret" : undefined,
    );

    expect(authConfig.accessToken.secret()).toBe("new-secret");
    expect(logWarn).not.toHaveBeenCalled();
  });

  it("falls back to the deprecated jwt.* key and warns", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.jwt.secret" ? "legacy-secret" : undefined,
    );

    expect(authConfig.accessToken.secret()).toBe("legacy-secret");
    expect(logWarn).toHaveBeenCalledOnce();
  });

  it("returns the documented defaults when nothing is configured", () => {
    expect(authConfig.accessToken.algorithm()).toBe("HS256");
    expect(authConfig.accessToken.expiresIn()).toBeUndefined();
    expect(authConfig.refreshToken.enabled()).toBe(true);
    expect(authConfig.refreshToken.expiresIn()).toBe("7d");
    expect(authConfig.refreshToken.rotation()).toBe(true);
    expect(authConfig.refreshToken.maxPerUser()).toBe(5);
    expect(authConfig.refreshToken.logoutWithoutToken()).toBe("revoke-all");
  });

  it("honours a falsy-but-set value rather than the default", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.refreshToken.enabled" ? false : undefined,
    );

    expect(authConfig.refreshToken.enabled()).toBe(false);
  });

  it("warns at most once for the same legacy key", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.jwt.refresh.rotation" ? false : undefined,
    );

    authConfig.refreshToken.rotation();
    authConfig.refreshToken.rotation();

    expect(logWarn).toHaveBeenCalledOnce();
  });
});

describe("authConfig expiresInMs", () => {
  function withConfig(key: string, value: unknown) {
    configKey.mockImplementation((configuredKey: string) =>
      configuredKey === key ? value : undefined,
    );
  }

  it("parses a valid access-token duration to milliseconds", () => {
    withConfig("auth.accessToken.expiresIn", "30 days");

    expect(authConfig.accessToken.expiresInMs()).toBe(2_592_000_000);
  });

  it("defaults the access token to 1h when unset", () => {
    expect(authConfig.accessToken.expiresInMs()).toBe(3_600_000);
  });

  it("defaults the refresh token to 7d when unset", () => {
    expect(authConfig.refreshToken.expiresInMs()).toBe(604_800_000);
  });

  it("resolves through the deprecated jwt.* keys too", () => {
    withConfig("auth.jwt.expiresIn", "2h");

    expect(authConfig.accessToken.expiresInMs()).toBe(7_200_000);
  });

  it.each(["30dayz", "thirty days", "0d", "-1h", "", 2_592_000, true])(
    "throws naming auth.accessToken.expiresIn for %o",
    (value) => {
      withConfig("auth.accessToken.expiresIn", value);

      expect(() => authConfig.accessToken.expiresInMs()).toThrow(/auth\.accessToken\.expiresIn/);
    },
  );

  it.each(["30dayz", "0d", ""])("throws naming auth.refreshToken.expiresIn for %o", (value) => {
    withConfig("auth.refreshToken.expiresIn", value);

    expect(() => authConfig.refreshToken.expiresInMs()).toThrow(/auth\.refreshToken\.expiresIn/);
  });

  it("quotes the offending value in the error message", () => {
    withConfig("auth.accessToken.expiresIn", "30dayz");

    expect(() => authConfig.accessToken.expiresInMs()).toThrow(/"30dayz"/);
  });

  it("accepts NO_EXPIRATION", () => {
    withConfig("auth.accessToken.expiresIn", NO_EXPIRATION);

    expect(authConfig.accessToken.expiresInMs()).toBe(3_155_760_000_000);
  });
});

describe("authConfig cookie.refreshName", () => {
  it("defaults to refresh_token", () => {
    configKey.mockImplementation((_key: string, fallback?: unknown) => fallback);

    expect(authConfig.cookie.refreshName()).toBe("refresh_token");
  });

  it("honours the auth.cookie.refreshName override", () => {
    configKey.mockImplementation((key: string, fallback?: unknown) =>
      key === "auth.cookie.refreshName" ? "rt" : fallback,
    );

    expect(authConfig.cookie.refreshName()).toBe("rt");
  });
});

describe("production configuration warnings", () => {
  const previousEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = "production";
  });

  afterEach(() => {
    process.env.NODE_ENV = previousEnv;
  });

  it("accepts a 64-character secret silently", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.accessToken.secret" ? "a".repeat(64) : undefined,
    );

    authConfig.accessToken.secret();

    expect(logWarn).not.toHaveBeenCalled();
  });

  it("warns once, without throwing, about a secret shorter than 32 bytes", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.accessToken.secret" ? "secret" : undefined,
    );

    expect(authConfig.accessToken.secret()).toBe("secret");
    authConfig.accessToken.secret();

    expect(logWarn).toHaveBeenCalledOnce();
    expect(String(logWarn.mock.calls[0]?.[2])).toContain("jwt.generate");
  });

  it("warns once about an access-token lifetime over 30 days", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.accessToken.expiresIn" ? NO_EXPIRATION : undefined,
    );

    authConfig.accessToken.expiresInMs();
    authConfig.accessToken.expiresInMs();

    expect(logWarn).toHaveBeenCalledOnce();
    expect(String(logWarn.mock.calls[0]?.[2])).toContain("30 days");
  });

  it("stays quiet outside production", () => {
    process.env.NODE_ENV = "development";
    configKey.mockImplementation((key: string) =>
      key === "auth.refreshToken.secret" ? "short" : undefined,
    );

    authConfig.refreshToken.secret();

    expect(logWarn).not.toHaveBeenCalled();
  });
});

describe("passkeys.userVerification default", () => {
  it('warns once that the default changes in 6.0 when it is not set, and keeps "preferred"', () => {
    expect(authConfig.passkeys.userVerification()).toBe("preferred");
    expect(authConfig.passkeys.userVerification()).toBe("preferred");

    expect(logWarn).toHaveBeenCalledOnce();
    expect(logWarn.mock.calls[0]?.[2]).toContain("6.0");
  });

  it("stays quiet when the value is set explicitly", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.passkeys" ? { userVerification: "preferred" } : undefined,
    );

    expect(authConfig.passkeys.userVerification()).toBe("preferred");
    expect(logWarn).not.toHaveBeenCalled();
  });
});

describe("previous secrets", () => {
  it("reads only non-empty strings", () => {
    configKey.mockImplementation((key: string) =>
      key === "auth.accessToken.previousSecrets"
        ? ["a-previous-secret-of-at-least-32-bytes!", "", 5, null]
        : undefined,
    );

    expect(authConfig.accessToken.previousSecrets()).toEqual([
      "a-previous-secret-of-at-least-32-bytes!",
    ]);
  });

  it("is empty when nothing is configured", () => {
    expect(authConfig.accessToken.previousSecrets()).toEqual([]);
    expect(authConfig.refreshToken.previousSecrets()).toEqual([]);
  });
});

describe("impliedUserType", () => {
  function configure(values: Record<string, unknown>) {
    configKey.mockImplementation((key: string) => values[key]);
  }

  it("is auth.defaultUserType when set, whatever else is configured", () => {
    configure({ "auth.defaultUserType": "admin", "auth.userType": { user: {}, admin: {} } });

    expect(authConfig.impliedUserType()).toBe("admin");
  });

  it("is the only configured user type when there is no default", () => {
    configure({ "auth.userType": { client: {} } });

    expect(authConfig.impliedUserType()).toBe("client");
  });

  it("is undefined with several types and no default, and with no types", () => {
    configure({ "auth.userType": { user: {}, admin: {} } });
    expect(authConfig.impliedUserType()).toBeUndefined();

    configure({});
    expect(authConfig.impliedUserType()).toBeUndefined();
  });
});

describe("refreshToken.conflictRetry", () => {
  /** The settings are read once per process, so each case needs a fresh module. */
  async function read(value: unknown) {
    configKey.mockImplementation((key: string) =>
      key === "auth.refreshToken.conflictRetry" ? value : undefined,
    );
    vi.resetModules();

    const { authConfig: fresh } = await import("./auth-config");

    return fresh.refreshToken.conflictRetry();
  }

  it.each([undefined, null, {}])("uses the defaults for %s", async (value) => {
    expect(await read(value)).toEqual({
      attempts: DEFAULT_CONFLICT_RETRY_ATTEMPTS,
      initialDelayMs: DEFAULT_CONFLICT_RETRY_INITIAL_DELAY_MS,
      maxDelayMs: DEFAULT_CONFLICT_RETRY_MAX_DELAY_MS,
    });
  });

  it("applies an override and keeps the other defaults", async () => {
    expect(await read({ attempts: 3, initialDelayMs: 0 })).toEqual({
      attempts: 3,
      initialDelayMs: 0,
      maxDelayMs: DEFAULT_CONFLICT_RETRY_MAX_DELAY_MS,
    });
  });

  it("reads the config once per process", async () => {
    vi.resetModules();
    const { authConfig: fresh } = await import("./auth-config");

    fresh.refreshToken.conflictRetry();
    fresh.refreshToken.conflictRetry();

    expect(configKey).toHaveBeenCalledOnce();
  });

  it.each([
    [{ attempts: 0 }, "auth.refreshToken.conflictRetry.attempts", "0"],
    [{ attempts: 2.5 }, "auth.refreshToken.conflictRetry.attempts", "2.5"],
    [{ initialDelayMs: -1 }, "auth.refreshToken.conflictRetry.initialDelayMs", "-1"],
    [{ maxDelayMs: "250" }, "auth.refreshToken.conflictRetry.maxDelayMs", '"250"'],
    [false, "auth.refreshToken.conflictRetry", "false"],
    [[8], "auth.refreshToken.conflictRetry", "an array"],
  ])("rejects %j", async (value, key, received) => {
    const failure = await read(value).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TypeError);
    expect((failure as Error).message).toContain(`Invalid ${key}:`);
    expect((failure as Error).message).toContain(`Received ${received}.`);
  });
});

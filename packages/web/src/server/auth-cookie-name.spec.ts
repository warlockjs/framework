import { afterEach, describe, expect, it } from "vitest";
import { setConfig } from "@warlock.js/core";
import { resetAuthCookieNameForTests, resolveAuthCookieName } from "./auth-cookie-name";

describe("resolveAuthCookieName", () => {
  afterEach(() => {
    setConfig("auth.cookie.name", undefined as never);
    resetAuthCookieNameForTests();
  });

  it("defaults to access_token", () => {
    expect(resolveAuthCookieName()).toBe("access_token");
  });

  it("keeps the value while config does not change", () => {
    setConfig("auth.cookie.name", "first");

    expect(resolveAuthCookieName()).toBe("first");
    expect(resolveAuthCookieName()).toBe("first");
  });

  it("sees a config change without a reset", () => {
    setConfig("auth.cookie.name", "first");

    expect(resolveAuthCookieName()).toBe("first");

    setConfig("auth.cookie.name", "second");

    expect(resolveAuthCookieName()).toBe("second");
  });

  it("reads the config again after a reset", () => {
    setConfig("auth.cookie.name", "first");
    resolveAuthCookieName();
    setConfig("auth.cookie.name", "second");
    resetAuthCookieNameForTests();

    expect(resolveAuthCookieName()).toBe("second");
  });
});

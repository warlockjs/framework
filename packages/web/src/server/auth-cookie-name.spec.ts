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

  it("reads the config once per process", () => {
    setConfig("auth.cookie.name", "first");

    expect(resolveAuthCookieName()).toBe("first");

    setConfig("auth.cookie.name", "second");

    expect(resolveAuthCookieName()).toBe("first");
  });

  it("reads the config again after a reset", () => {
    setConfig("auth.cookie.name", "first");
    resolveAuthCookieName();
    setConfig("auth.cookie.name", "second");
    resetAuthCookieNameForTests();

    expect(resolveAuthCookieName()).toBe("second");
  });
});

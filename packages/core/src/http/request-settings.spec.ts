import config from "@mongez/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfigVersion, invalidateConfigReads } from "../config/config-getter";
import { getRequestSettings, resetRequestSettingsForTests } from "./request-settings";

describe("request settings", () => {
  beforeEach(() => {
    resetRequestSettingsForTests();
  });

  afterEach(() => {
    config.set("http", undefined);
    config.set("app", undefined);
    vi.restoreAllMocks();
  });

  it("resolves the defaults when nothing is configured", () => {
    const settings = getRequestSettings();

    expect(settings.log).toBe(false);
    expect(settings.logPhasesAsInfo).toBe(false);
    expect(settings.maxInputArrayIndex).toBe(1000);
    expect(settings.maxInputDepth).toBe(32);
    expect(settings.cookiesJson).toBe(true);
    expect(settings.locale.defaultLocaleCode).toBe("en");
    expect(settings.requestIdHeader).toEqual({ enabled: true, name: "X-Request-Id" });
  });

  it("reads config once: the same object comes back until config changes", () => {
    const first = getRequestSettings();
    expect(getRequestSettings()).toBe(first);
    expect(getRequestSettings()).toBe(first);
  });

  it("sees a config write without a manual reset", () => {
    expect(getRequestSettings().log).toBe(false);

    config.set("http", { log: true, logPhases: "info", input: { maxDepth: 4, maxArrayIndex: 7 } });

    const settings = getRequestSettings();

    expect(settings.log).toBe(true);
    expect(settings.logPhasesAsInfo).toBe(true);
    expect(settings.maxInputDepth).toBe(4);
    expect(settings.maxInputArrayIndex).toBe(7);
  });

  it("falls back to the default for an invalid input limit", () => {
    config.set("http", { input: { maxDepth: 0, maxArrayIndex: -1 } });

    expect(getRequestSettings().maxInputDepth).toBe(32);
    expect(getRequestSettings().maxInputArrayIndex).toBe(1000);
  });

  it("resolves the locale list and the request id header name", () => {
    config.set("app", { localeCode: "ar", localeCodes: ["ar", "en"] });
    config.set("http", { requestId: { header: "X-Correlation-Id" }, cookies: { json: false } });

    const settings = getRequestSettings();

    expect(settings.locale).toEqual({ defaultLocaleCode: "ar", localeCodes: ["ar", "en"] });
    expect(settings.requestIdHeader).toEqual({ enabled: true, name: "X-Correlation-Id" });
    expect(settings.cookiesJson).toBe(false);
  });

  it("a replaced config getter counts as a change", () => {
    getRequestSettings();

    vi.spyOn(config, "get").mockImplementation(((key: string) =>
      key === "http.log" ? true : undefined) as typeof config.get);

    expect(getRequestSettings().log).toBe(true);
  });

  it("sees a write made after a spy on config.set was restored", () => {
    vi.spyOn(config, "set");
    getRequestSettings();
    vi.restoreAllMocks();

    config.set("http", { log: true });

    expect(getRequestSettings().log).toBe(true);
  });

  it("sees a replaced config data object", () => {
    expect(getRequestSettings().log).toBe(false);

    const previous = config.data;
    config.data = { ...previous, http: { log: true } };

    try {
      expect(getRequestSettings().log).toBe(true);
    } finally {
      config.data = previous;
    }
  });

  it("does not see a write into list() until invalidateConfigReads()", () => {
    getRequestSettings();

    const list = config.list() as Record<string, any>;
    list.http = { log: true };

    expect(getRequestSettings().log).toBe(false);

    invalidateConfigReads();

    expect(getRequestSettings().log).toBe(true);
  });

  it("keeps one version while nothing changes", () => {
    const first = getConfigVersion();

    expect(getConfigVersion()).toBe(first);
  });
});

import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS,
  DEFAULT_PAGE_CACHE_FAILURE_LOG_INTERVAL_MS,
  DEFAULT_PAGE_CACHE_MAX_BACKGROUND_REFRESHES,
  readPageCacheFailureLogInterval,
  resolvePageCacheFailureLogInterval,
  readPageCacheMaxBackgroundRefreshes,
  readPageCacheRenderWaitTimeout,
  resolvePageCacheMaxBackgroundRefreshes,
  resetPageCacheConfigForTests,
  resolvePageCacheRenderWaitTimeout,
} from "./page-cache-config";

afterEach(() => {
  config.set("pageCache", {});
  resetPageCacheConfigForTests();
});

describe("pageCache.renderWaitTimeout", () => {
  it("defaults to 30000 ms", () => {
    expect(DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS).toBe(30_000);
    expect(resolvePageCacheRenderWaitTimeout(undefined)).toBe(30_000);
    expect(readPageCacheRenderWaitTimeout()).toBe(30_000);
  });

  it("takes an override", () => {
    expect(resolvePageCacheRenderWaitTimeout(5000)).toBe(5000);
  });

  it("reads a missing key (null in the config store) as the default", () => {
    expect(resolvePageCacheRenderWaitTimeout(null)).toBe(30_000);
    config.set("pageCache", {});
    expect(readPageCacheRenderWaitTimeout()).toBe(30_000);
  });

  it.each([0, -1, 1.5, "30s"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolvePageCacheRenderWaitTimeout(value)).toThrow(TypeError);
    expect(() => resolvePageCacheRenderWaitTimeout(value)).toThrow(/pageCache\.renderWaitTimeout/);
  });

  it("reads the config key once per process", () => {
    config.set("pageCache", { renderWaitTimeout: 1000 });
    expect(readPageCacheRenderWaitTimeout()).toBe(1000);

    config.set("pageCache", { renderWaitTimeout: 2000 });
    expect(readPageCacheRenderWaitTimeout()).toBe(1000);
  });
});

describe("pageCache.maxBackgroundRefreshes", () => {
  it("defaults to 16", () => {
    expect(DEFAULT_PAGE_CACHE_MAX_BACKGROUND_REFRESHES).toBe(16);
    expect(resolvePageCacheMaxBackgroundRefreshes(undefined)).toBe(16);
    expect(readPageCacheMaxBackgroundRefreshes()).toBe(16);
  });

  it("takes an override", () => {
    expect(resolvePageCacheMaxBackgroundRefreshes(4)).toBe(4);
  });

  it.each([0, -1, 1.5, "16"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolvePageCacheMaxBackgroundRefreshes(value)).toThrow(TypeError);
    expect(() => resolvePageCacheMaxBackgroundRefreshes(value)).toThrow(
      /pageCache\.maxBackgroundRefreshes/,
    );
  });

  it("reads the config key once per process", () => {
    config.set("pageCache", { maxBackgroundRefreshes: 3 });
    expect(readPageCacheMaxBackgroundRefreshes()).toBe(3);

    config.set("pageCache", { maxBackgroundRefreshes: 9 });
    expect(readPageCacheMaxBackgroundRefreshes()).toBe(3);
  });
});

describe("pageCache.failureLogInterval", () => {
  it("defaults to 60000 ms", () => {
    expect(DEFAULT_PAGE_CACHE_FAILURE_LOG_INTERVAL_MS).toBe(60_000);
    expect(resolvePageCacheFailureLogInterval(undefined)).toBe(60_000);
    expect(readPageCacheFailureLogInterval()).toBe(60_000);
  });

  it("takes an override", () => {
    expect(resolvePageCacheFailureLogInterval(1000)).toBe(1000);
  });

  it.each([0, -1, 1.5, "60s"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolvePageCacheFailureLogInterval(value)).toThrow(TypeError);
    expect(() => resolvePageCacheFailureLogInterval(value)).toThrow(
      /pageCache\.failureLogInterval/,
    );
  });

  it("reads the config key once per process", () => {
    config.set("pageCache", { failureLogInterval: 5 });
    expect(readPageCacheFailureLogInterval()).toBe(5);

    config.set("pageCache", { failureLogInterval: 9 });
    expect(readPageCacheFailureLogInterval()).toBe(5);
  });
});

import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS,
  readPageCacheRenderWaitTimeout,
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

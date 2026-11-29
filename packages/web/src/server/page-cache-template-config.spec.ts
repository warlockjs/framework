/**
 * The create-warlock template's cache and pageCache configs, loaded for real:
 * a scaffolded app on redis must resolve a page cache namespace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolvePageCacheDeployment } from "./page-cache-deployment";
import { findPageCacheNamespaceProblem } from "./page-cache-boot-check";

const templateConfig = "../../../create-warlock/templates/warlock/src/config";
const touchedEnv = ["CACHE_DRIVER", "PAGE_CACHE_NAMESPACE", "APP_NAME", "NODE_ENV"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const name of touchedEnv) saved[name] = process.env[name];
  vi.resetModules();
});

afterEach(async () => {
  for (const name of touchedEnv) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }

  const { setConfig } = await import("@warlock.js/core");

  setConfig("cache", undefined as never);
  setConfig("pageCache", undefined as never);
});

async function loadTemplateConfig() {
  const { setConfig } = await import("@warlock.js/core");
  const cache = (await import(/* @vite-ignore */ `${templateConfig}/cache`)).default;
  const pageCache = (await import(/* @vite-ignore */ `${templateConfig}/pageCache`)).default;

  setConfig("cache", cache);
  setConfig("pageCache", pageCache);

  return { cache, pageCache };
}

describe("create-warlock template page cache config", () => {
  it("resolves a namespace on redis from APP_NAME and NODE_ENV", async () => {
    process.env.CACHE_DRIVER = "redis";
    process.env.APP_NAME = "shop";
    process.env.NODE_ENV = "production";
    delete process.env.PAGE_CACHE_NAMESPACE;

    const { cache, pageCache } = await loadTemplateConfig();

    expect(cache.default).toBe("redis");
    expect(typeof cache.options.redis.globalPrefix).toBe("function");
    expect(pageCache.namespace).toBe("shop-production");
    expect(resolvePageCacheDeployment("redis", cache.options.redis.globalPrefix)).toBe(
      "shop-production",
    );
    expect(findPageCacheNamespaceProblem()).toBeUndefined();
  });

  it("lets PAGE_CACHE_NAMESPACE override the default", async () => {
    process.env.CACHE_DRIVER = "redis";
    process.env.PAGE_CACHE_NAMESPACE = "shop-staging";

    const { pageCache } = await loadTemplateConfig();

    expect(pageCache.namespace).toBe("shop-staging");
  });
});

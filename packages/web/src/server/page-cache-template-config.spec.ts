/**
 * The create-warlock template's `src/config/pageCache.ts`, evaluated for real:
 * a scaffolded app on a shared driver whose `globalPrefix` is a function (the
 * template's redis setup) must resolve a page cache namespace.
 *
 * Only that one file is loaded. It imports nothing but `env` from core, so the
 * spec does not depend on the template's other configs or their drivers. Each
 * load gets its own query string, so the file re-reads the environment without
 * resetting the module registry.
 */
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setConfig } from "@warlock.js/core";

import { findPageCacheNamespaceProblem } from "./page-cache-boot-check";
import { resolvePageCacheDeployment } from "./page-cache-deployment";

const templatePageCache = fileURLToPath(
  new URL("../../../create-warlock/templates/warlock/src/config/pageCache.ts", import.meta.url),
);

let loads = 0;

async function loadTemplatePageCache(): Promise<{ namespace: unknown }> {
  loads += 1;

  const module = await import(/* @vite-ignore */ `${templatePageCache}?load=${loads}`);

  return module.default;
}

afterEach(() => {
  vi.unstubAllEnvs();
  setConfig("cache", undefined as never);
  setConfig("pageCache", undefined as never);
});

describe("create-warlock template page cache config", () => {
  it("resolves a namespace on redis from APP_NAME and NODE_ENV", async () => {
    vi.stubEnv("APP_NAME", "shop");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAGE_CACHE_NAMESPACE", "");

    const pageCache = await loadTemplatePageCache();

    setConfig("pageCache", pageCache as never);
    setConfig("cache", {
      default: "redis",
      drivers: {},
      options: { redis: { globalPrefix: () => "shop" } },
    } as never);

    expect(pageCache.namespace).toBe("shop-production");
    expect(resolvePageCacheDeployment("redis", () => "shop")).toBe("shop-production");
    expect(await findPageCacheNamespaceProblem()).toBeUndefined();
  });

  it("lets PAGE_CACHE_NAMESPACE override the default", async () => {
    vi.stubEnv("APP_NAME", "shop");
    vi.stubEnv("PAGE_CACHE_NAMESPACE", "shop-staging");

    expect((await loadTemplatePageCache()).namespace).toBe("shop-staging");
  });
});

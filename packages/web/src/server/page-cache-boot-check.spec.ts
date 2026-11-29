import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryExtendedCacheDriver, RedisCacheDriver } from "@warlock.js/cache";
import { setConfig } from "@warlock.js/core";

import {
  findPageCacheNamespaceProblem,
  notePageCacheRoute,
  readPageCacheBootState,
  reportPageCacheNamespaceAtBoot,
  resetPageCacheBootCheckForTests,
} from "./page-cache-boot-check";
import type { PageCacheOptIn } from "../routing/route-identity";

let errorLog: ReturnType<typeof vi.spyOn>;

const serverCache: PageCacheOptIn = { public: true, maxAge: 60, serverCache: true, tags: ["a"] };

function configure(options: {
  driver: string;
  driverClass?: unknown;
  globalPrefix?: unknown;
  namespace?: unknown;
}): void {
  setConfig("cache", {
    default: options.driver,
    drivers: options.driverClass === undefined ? {} : { [options.driver]: options.driverClass },
    options: { [options.driver]: { globalPrefix: options.globalPrefix } },
  } as never);
  setConfig(
    "pageCache",
    (options.namespace === undefined ? undefined : { namespace: options.namespace }) as never,
  );
}

beforeEach(() => {
  resetPageCacheBootCheckForTests();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  setConfig("cache", undefined as never);
  setConfig("pageCache", undefined as never);
});

describe("page cache boot check", () => {
  it("logs one error naming the fix when a serverCache route has no namespace on redis", async () => {
    configure({ driver: "redis", driverClass: RedisCacheDriver, globalPrefix: () => "store" });
    notePageCacheRoute("home", serverCache);

    await reportPageCacheNamespaceAtBoot();
    await reportPageCacheNamespaceAtBoot();

    expect(errorLog).toHaveBeenCalledOnce();

    const message = String(errorLog.mock.calls[0]?.[0]);

    expect(message.startsWith("[warlock:web] ")).toBe(true);
    expect(message).not.toContain("[warlock:web] [warlock:web]");
    expect(message).toContain("PAGE_CACHE_NAMESPACE");
    expect(readPageCacheBootState().problem).toBeDefined();
  });

  it("stays silent when pageCache.namespace is set", async () => {
    configure({ driver: "redis", globalPrefix: () => "store", namespace: "shop-production" });
    notePageCacheRoute("home", serverCache);

    await reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
    expect(readPageCacheBootState().problem).toBeUndefined();
  });

  it("stays silent when PAGE_CACHE_NAMESPACE is set", async () => {
    vi.stubEnv("PAGE_CACHE_NAMESPACE", "shop-staging");
    configure({ driver: "redis", globalPrefix: () => "store" });
    notePageCacheRoute("home", serverCache);

    try {
      await reportPageCacheNamespaceAtBoot();
    } finally {
      vi.unstubAllEnvs();
    }

    expect(errorLog).not.toHaveBeenCalled();
  });

  it("stays silent when the driver has a static prefix", async () => {
    configure({ driver: "redis", globalPrefix: "shop" });
    notePageCacheRoute("home", serverCache);

    await reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
  });

  it("stays silent for an in-process driver", async () => {
    configure({ driver: "memory", globalPrefix: () => "store" });

    expect(await findPageCacheNamespaceProblem()).toBeUndefined();
  });

  it("judges an in-process driver registered under another name by its class", async () => {
    configure({ driver: "local", driverClass: MemoryExtendedCacheDriver, globalPrefix: () => "s" });

    expect(await findPageCacheNamespaceProblem()).toBeUndefined();
  });

  it("names a refused namespace value with the package prefix", async () => {
    configure({ driver: "redis", globalPrefix: () => "store", namespace: "" });
    notePageCacheRoute("home", serverCache);

    await reportPageCacheNamespaceAtBoot();

    expect(String(errorLog.mock.calls[0]?.[0])).toMatch(
      /^\[warlock:web\] "pageCache\.namespace" must be a non-empty string/,
    );
  });

  it("stays silent when no route uses serverCache", async () => {
    configure({ driver: "redis", globalPrefix: () => "store" });
    notePageCacheRoute("about", { public: true, maxAge: 60 });
    notePageCacheRoute("contact", undefined);

    await reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
  });

  it("counts each route once across dev reinstalls and drops one that opts out", () => {
    notePageCacheRoute("home", serverCache);
    notePageCacheRoute("home", serverCache);
    notePageCacheRoute("posts", serverCache);

    expect(readPageCacheBootState().serverCacheRoutes).toBe(2);

    notePageCacheRoute("posts", { public: true, maxAge: 60 });

    expect(readPageCacheBootState().serverCacheRoutes).toBe(1);
  });
});

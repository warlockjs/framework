import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setConfig } from "@warlock.js/core";

import {
  findPageCacheNamespaceProblem,
  notePageCacheRoute,
  readPageCacheBootState,
  reportPageCacheNamespaceAtBoot,
  resetPageCacheBootCheckForTests,
} from "./page-cache-boot-check";

let errorLog: ReturnType<typeof vi.spyOn>;

function configure(options: { driver: string; globalPrefix?: unknown; namespace?: unknown }): void {
  setConfig("cache", {
    default: options.driver,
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
});

afterEach(() => {
  errorLog.mockRestore();
  setConfig("cache", undefined as never);
  setConfig("pageCache", undefined as never);
});

describe("page cache boot check", () => {
  it("logs one error naming the fix when a serverCache route has no namespace on redis", () => {
    configure({ driver: "redis", globalPrefix: () => "store" });
    notePageCacheRoute({ public: true, maxAge: 60, serverCache: true, tags: ["a"] });

    reportPageCacheNamespaceAtBoot();
    reportPageCacheNamespaceAtBoot();

    expect(errorLog).toHaveBeenCalledOnce();
    expect(String(errorLog.mock.calls[0]?.[0])).toContain("[warlock:web]");
    expect(String(errorLog.mock.calls[0]?.[0])).toContain("PAGE_CACHE_NAMESPACE");
    expect(readPageCacheBootState().problem).toBeDefined();
  });

  it("stays silent when pageCache.namespace is set", () => {
    configure({ driver: "redis", globalPrefix: () => "store", namespace: "shop-production" });
    notePageCacheRoute({ public: true, maxAge: 60, serverCache: true, tags: ["a"] });

    reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
    expect(readPageCacheBootState().problem).toBeUndefined();
  });

  it("stays silent when the driver has a static prefix", () => {
    configure({ driver: "redis", globalPrefix: "shop" });
    notePageCacheRoute({ public: true, maxAge: 60, serverCache: true, tags: ["a"] });

    reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
  });

  it("stays silent for an in-process driver", () => {
    configure({ driver: "memory", globalPrefix: () => "store" });
    notePageCacheRoute({ public: true, maxAge: 60, serverCache: true, tags: ["a"] });

    expect(findPageCacheNamespaceProblem()).toBeUndefined();
  });

  it("stays silent when no route uses serverCache", () => {
    configure({ driver: "redis", globalPrefix: () => "store" });
    notePageCacheRoute({ public: true, maxAge: 60 });
    notePageCacheRoute(undefined);

    reportPageCacheNamespaceAtBoot();

    expect(errorLog).not.toHaveBeenCalled();
  });
});

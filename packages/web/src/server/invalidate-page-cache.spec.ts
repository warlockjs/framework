import { beforeEach, describe, expect, it, vi } from "vitest";

const { invalidate, tags, broadcastSocketEvent, resolveStore, reportFailure } = vi.hoisted(() => {
  const invalidate = vi.fn();
  return {
    invalidate,
    tags: vi.fn(() => ({ invalidate })),
    broadcastSocketEvent: vi.fn(),
    resolveStore: vi.fn(),
    reportFailure: vi.fn(),
  };
});

vi.mock("@warlock.js/core", () => ({ broadcastSocketEvent }));
vi.mock("./page-cache-store-driver", () => ({ resolvePageCacheStoreDriver: resolveStore }));
vi.mock("./page-route-handler/store-page-cache-after-render", () => ({
  reportPageCacheFailure: reportFailure,
}));

import { invalidatePageCache } from "./invalidate-page-cache";
import {
  InvalidPageCacheNamespaceError,
  PageCacheNamespaceRequiredError,
} from "./page-cache-deployment";

beforeEach(() => {
  vi.clearAllMocks();
  invalidate.mockResolvedValue(undefined);
  resolveStore.mockResolvedValue({ driver: { tags }, namespace: "warlock.page.demo" });
});

describe("page invalidation push", () => {
  it("broadcasts public dependency tags only after cache eviction completes", async () => {
    let release = () => {};
    invalidate.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const pending = invalidatePageCache(["products", "products"]);
    await Promise.resolve();
    expect(broadcastSocketEvent).not.toHaveBeenCalled();
    release();
    await pending;
    expect(tags).toHaveBeenCalledWith(["warlock.page.demo.products", "warlock.page.demo.products"]);
    expect(broadcastSocketEvent).toHaveBeenCalledWith("warlock:page-invalidated", {
      tags: ["products"],
    });
  });

  it("does not announce an eviction that failed", async () => {
    invalidate.mockRejectedValue(new Error("store unavailable"));
    await expect(invalidatePageCache(["products"])).rejects.toThrow("store unavailable");
    expect(broadcastSocketEvent).not.toHaveBeenCalled();
  });

  it("still evicts when no socket is available", async () => {
    broadcastSocketEvent.mockReturnValue(false);
    await expect(invalidatePageCache(["products"])).resolves.toBeUndefined();
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it("is a no-op, reported once, when no page cache namespace resolves", async () => {
    const error = new PageCacheNamespaceRequiredError("redis");
    resolveStore.mockRejectedValue(error);

    await expect(invalidatePageCache(["products"])).resolves.toBeUndefined();

    expect(reportFailure).toHaveBeenCalledWith("invalidate", error);
    expect(tags).not.toHaveBeenCalled();
    expect(broadcastSocketEvent).toHaveBeenCalledWith("warlock:page-invalidated", {
      tags: ["products"],
    });
  });

  it("treats an invalid configured namespace the same way", async () => {
    resolveStore.mockRejectedValue(new InvalidPageCacheNamespaceError(""));

    await expect(invalidatePageCache(["products"])).resolves.toBeUndefined();
    expect(reportFailure).toHaveBeenCalledOnce();
  });

  it("still throws any other resolution failure", async () => {
    resolveStore.mockRejectedValue(new Error("redis down"));

    await expect(invalidatePageCache(["products"])).rejects.toThrow("redis down");
    expect(reportFailure).not.toHaveBeenCalled();
    expect(broadcastSocketEvent).not.toHaveBeenCalled();
  });
});

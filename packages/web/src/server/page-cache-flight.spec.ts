import config from "@mongez/config";
import { afterEach, expect, it, vi } from "vitest";
import type { PageCacheOptIn } from "../routing/route-identity";
import { claimPageRender } from "./page-cache-flight";
import { resetPageCacheConfigForTests } from "./page-cache-config";

afterEach(() => {
  vi.useRealTimers();
  config.set("pageCache", {});
  resetPageCacheConfigForTests();
});

it("releases followers of a stalled write and keeps the successor's slot", async () => {
  vi.useFakeTimers();
  const cache: PageCacheOptIn = { public: true, serverCache: true, maxAge: 60 };
  const first = claimPageRender(cache, "page");
  const follower = claimPageRender(cache, "page");
  expect(first.finish).toBeTypeOf("function");
  expect(follower.wait).toBeInstanceOf(Promise);

  await vi.advanceTimersByTimeAsync(29_999);
  expect(claimPageRender(cache, "page").wait).toBe(follower.wait);
  await vi.advanceTimersByTimeAsync(1);
  await expect(follower.wait).resolves.toBe(false);

  const successor = claimPageRender(cache, "page");
  const nextFollower = claimPageRender(cache, "page");
  first.finish?.(true);
  expect(claimPageRender(cache, "page").wait).toBe(nextFollower.wait);
  successor.finish?.(true);
  await expect(nextFollower.wait).resolves.toBe(true);
});

it("releases followers after pageCache.renderWaitTimeout when it is set", async () => {
  vi.useFakeTimers();
  config.set("pageCache", { renderWaitTimeout: 5000 });
  resetPageCacheConfigForTests();
  const cache: PageCacheOptIn = { public: true, serverCache: true, maxAge: 60 };
  const first = claimPageRender(cache, "short-wait");
  const follower = claimPageRender(cache, "short-wait");
  expect(first.finish).toBeTypeOf("function");

  await vi.advanceTimersByTimeAsync(4999);
  expect(claimPageRender(cache, "short-wait").wait).toBe(follower.wait);
  await vi.advanceTimersByTimeAsync(1);
  await expect(follower.wait).resolves.toBe(false);
});

it("throws a TypeError naming the key when pageCache.renderWaitTimeout is invalid", () => {
  config.set("pageCache", { renderWaitTimeout: -1 });
  resetPageCacheConfigForTests();
  const cache: PageCacheOptIn = { public: true, serverCache: true, maxAge: 60 };

  expect(() => claimPageRender(cache, "invalid")).toThrow(/pageCache\.renderWaitTimeout/);
});

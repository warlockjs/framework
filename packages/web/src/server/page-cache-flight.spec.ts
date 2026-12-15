import { afterEach, expect, it, vi } from "vitest";
import type { PageCacheOptIn } from "../routing/route-identity";
import { claimPageRender } from "./page-cache-flight";

afterEach(() => vi.useRealTimers());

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

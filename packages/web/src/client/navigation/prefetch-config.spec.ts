import { stringify } from "devalue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PREFETCH_CACHE_LIMIT,
  DEFAULT_PREFETCH_HOVER_DELAY_MS,
  DEFAULT_PREFETCH_MAX_IN_FLIGHT,
  DEFAULT_PREFETCH_TTL_MS,
  applyPrefetchConfig,
  getPrefetchConfig,
  resolvePrefetchConfig,
} from "./prefetch-config";
import {
  prefetchPageData,
  resetPrefetchCache,
  schedulePrefetchPageData,
  takePrefetchedPageData,
} from "./prefetch";

/**
 * `web.prefetch`: the resolver validates and fills defaults, and the prefetch
 * cache runs on whatever config is in effect (the default when nothing was
 * applied).
 */

const PAYLOAD = {
  appData: {},
  layoutData: {},
  pageData: {},
  shared: {},
  name: "products.list",
  locale: "en",
  translations: {},
};

function respondWith(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    url: "",
    redirected: false,
    text: async () => stringify(PAYLOAD),
  }));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock as unknown as ReturnType<typeof vi.fn>;
}

function holdRequests() {
  const settle: Array<() => void> = [];
  const fetchMock = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise((resolve, reject) => {
        (init.signal as AbortSignal).addEventListener("abort", () => reject(new Error("aborted")));
        settle.push(() =>
          resolve({
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "application/json" }),
            url: "",
            redirected: false,
            text: async () => stringify(PAYLOAD),
          }),
        );
      }),
  );

  vi.stubGlobal("fetch", fetchMock);

  return { settle, fetchMock };
}

beforeEach(() => {
  vi.stubGlobal("window", {});
  applyPrefetchConfig(undefined);
  resetPrefetchCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  applyPrefetchConfig(undefined);
  resetPrefetchCache();
});

describe("resolvePrefetchConfig", () => {
  it("fills every default when the key is absent", () => {
    expect(resolvePrefetchConfig(undefined)).toEqual({
      cacheLimit: DEFAULT_PREFETCH_CACHE_LIMIT,
      ttl: DEFAULT_PREFETCH_TTL_MS,
      hoverDelay: DEFAULT_PREFETCH_HOVER_DELAY_MS,
      maxInFlight: DEFAULT_PREFETCH_MAX_IN_FLIGHT,
    });
    expect(DEFAULT_PREFETCH_CACHE_LIMIT).toBe(10);
    expect(DEFAULT_PREFETCH_TTL_MS).toBe(30_000);
    expect(DEFAULT_PREFETCH_HOVER_DELAY_MS).toBe(65);
    expect(DEFAULT_PREFETCH_MAX_IN_FLIGHT).toBe(2);
  });

  it("keeps the given fields and defaults the rest", () => {
    expect(resolvePrefetchConfig({ ttl: 5000, hoverDelay: 0 })).toEqual({
      cacheLimit: DEFAULT_PREFETCH_CACHE_LIMIT,
      ttl: 5000,
      hoverDelay: 0,
      maxInFlight: DEFAULT_PREFETCH_MAX_IN_FLIGHT,
    });
  });

  it.each([
    ["cacheLimit", 0],
    ["cacheLimit", 2.5],
    ["ttl", -1],
    ["ttl", "30s"],
    ["hoverDelay", -5],
    ["maxInFlight", 0],
    ["maxInFlight", Number.NaN],
  ])("throws a TypeError naming web.prefetch.%s for %s", (field, value) => {
    expect(() => resolvePrefetchConfig({ [field]: value })).toThrow(TypeError);
    expect(() => resolvePrefetchConfig({ [field]: value })).toThrow(`web.prefetch.${field}`);
  });

  it("rejects a value that is not an object", () => {
    expect(() => resolvePrefetchConfig(5)).toThrow("web.prefetch");
    expect(() => resolvePrefetchConfig([])).toThrow(TypeError);
  });
});

describe("prefetch with a configured web.prefetch", () => {
  it("runs on the defaults when nothing was applied", () => {
    expect(getPrefetchConfig()).toBe(resolvePrefetchConfig(undefined));
  });

  it("keeps at most the configured number of pages", async () => {
    applyPrefetchConfig(resolvePrefetchConfig({ cacheLimit: 2 }));
    respondWith();

    for (const url of ["/a", "/b", "/c"]) await prefetchPageData(url);

    expect(takePrefetchedPageData("/a")).toBeUndefined();
    expect(takePrefetchedPageData("/b")).toBeDefined();
    expect(takePrefetchedPageData("/c")).toBeDefined();
  });

  it("serves a page only inside the configured ttl", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    applyPrefetchConfig(resolvePrefetchConfig({ ttl: 1000 }));
    respondWith();

    await prefetchPageData("/a");
    await prefetchPageData("/b");

    vi.setSystemTime(999);
    expect(takePrefetchedPageData("/a")).toBeDefined();

    vi.setSystemTime(1001);
    expect(takePrefetchedPageData("/b")).toBeUndefined();
  });

  it("waits the configured hover delay before prefetching", async () => {
    vi.useFakeTimers();
    applyPrefetchConfig(resolvePrefetchConfig({ hoverDelay: 500 }));
    const fetchMock = respondWith();

    schedulePrefetchPageData("/a");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("opens at most the configured number of requests at once", async () => {
    applyPrefetchConfig(resolvePrefetchConfig({ maxInFlight: 1 }));
    const { settle, fetchMock } = holdRequests();

    const all = ["/a", "/b"].map((url) => prefetchPageData(url));

    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    settle[0]!();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    settle[1]!();
    await Promise.all(all);
  });
});

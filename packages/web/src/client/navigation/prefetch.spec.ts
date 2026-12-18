import { stringify } from "devalue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelScheduledPrefetch,
  clearPrefetchCache,
  invalidatePrefetchTags,
  connectPrefetchChunkWarmer,
  prefetchPageData,
  resetPrefetchCache,
  schedulePrefetchPageData,
  takeOrJoinPrefetchedPageData,
  takePrefetchedPageData,
} from "./prefetch";
import {
  DEFAULT_PREFETCH_CACHE_LIMIT,
  DEFAULT_PREFETCH_HOVER_DELAY_MS,
  DEFAULT_PREFETCH_MAX_IN_FLIGHT,
  DEFAULT_PREFETCH_TTL_MS,
} from "./prefetch-config";

/**
 * The prefetch cache, and specifically the four ways a speculative fetch turns
 * into a defect:
 *
 *   - it reports a failure the user never asked for      → it is SILENT
 *   - it grows without bound                             → it is CAPPED
 *   - it serves a payload older than the last mutation   → it EXPIRES
 *   - it runs where there is no browser                  → it NO-OPS
 *
 * Every test here is one of those four. The happy path is a single test,
 * because the happy path is not what makes this feature risky.
 */

// This fixture must carry ALL SIX required keys of canon `896ff771`, because
// `fetch-page-data.ts` validates through the one shared gate,
// `isHydrationPayload` (`../../hydration-payload.ts`). A fixture missing any of
// them is rejected as `hard-navigate` and never cached, which is what was
// actually failing every "caches"/"expires"/"bound" test below (not a missing
// `window`; see the report for this file's history).
//
// This comment used to name a local `isPayloadShape` guard in
// `fetch-page-data.ts` that checked only `name` and a non-empty `locale`. That
// guard was deleted in `48caf92` — it was the weakest of three disagreeing
// copies of the contract. A comment naming a function that no longer exists is
// the same trap that commit fixed in `link.spec.ts`: a note that documents a
// PAST revision and reads as the current rule.
const PAYLOAD = {
  appData: {},
  layoutData: {},
  pageData: {},
  shared: {},
  name: "products.list",
  locale: "en",
  translations: {},
};

function respondWith(
  init: { status?: number; contentType?: string; body?: unknown; redirect?: string } = {},
): ReturnType<typeof vi.fn> {
  const status = init.status ?? 200;

  const fetchMock = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": init.contentType ?? "application/json" }),
    url: init.redirect ?? "",
    redirected: init.redirect !== undefined,
    // devalue is the page-data wire format: `fetchPageData` reads `.text()`
    // and decodes it with devalue's `parse`, never `.json()`.
    text: async () => stringify(init.body ?? PAYLOAD),
  }));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock as unknown as ReturnType<typeof vi.fn>;
}

beforeEach(() => {
  // The suite runs in `node`, where there is no `window` — which is exactly the
  // condition `prefetchPageData` refuses to run under, so a browser has to be
  // stated explicitly for anything here to happen at all.
  vi.stubGlobal("window", {});
  resetPrefetchCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetPrefetchCache();
});

describe("prefetchPageData", () => {
  it("drops a redirected prefetch when only the destination has known tags", async () => {
    respondWith({
      redirect: "https://shop.test/unavailable",
      body: { ...PAYLOAD, live: { tags: ["sales"] } },
    });
    await prefetchPageData("/inventory");
    invalidatePrefetchTags(["inventory"]);
    expect(takePrefetchedPageData("/inventory")).toBeUndefined();
  });

  it("retains only completed entries with explicit disjoint live tags", async () => {
    respondWith({ body: { ...PAYLOAD, live: { tags: ["products", "prices"] } } });
    await prefetchPageData("/products");
    respondWith({ body: { ...PAYLOAD, live: { tags: ["users"] } } });
    await prefetchPageData("/users");
    await prefetchPageData("/another");
    respondWith();
    await prefetchPageData("/unknown");

    invalidatePrefetchTags(["prices"]);
    expect(takePrefetchedPageData("/products")).toBeUndefined();
    expect(takePrefetchedPageData("/unknown")).toBeUndefined();
    expect(takePrefetchedPageData("/users")).toBeDefined();
    invalidatePrefetchTags([]);
    expect(takePrefetchedPageData("/another")).toBeUndefined();
  });

  it("caches the payload under the requested URL", async () => {
    respondWith();

    await prefetchPageData("/products");

    expect(takePrefetchedPageData("/products")).toEqual({
      type: "payload",
      payload: PAYLOAD,
      url: "/products",
    });
  });

  it("asks for page data, not a document", async () => {
    const fetchMock = respondWith();

    await prefetchPageData("/products");

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect((requestInit.headers as Record<string, string>)["x-warlock-data"]).toBeDefined();
  });

  it("does not re-fetch a URL already cached", async () => {
    const fetchMock = respondWith();

    await prefetchPageData("/products");
    await prefetchPageData("/products");

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("issues ONE request for concurrent prefetches of the same URL", async () => {
    const fetchMock = respondWith();

    await Promise.all([prefetchPageData("/products"), prefetchPageData("/products")]);

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not cache a result the navigation would have to hard-navigate", async () => {
    respondWith({ status: 404 });

    await prefetchPageData("/missing");

    expect(takePrefetchedPageData("/missing")).toBeUndefined();
  });

  it("is silent when the request fails outright", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );

    await expect(prefetchPageData("/products")).resolves.toBeUndefined();

    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(takePrefetchedPageData("/products")).toBeUndefined();
  });

  it("frees the in-flight slot after a failure, so a later hover may retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );

    await prefetchPageData("/products");

    const fetchMock = respondWith();

    await prefetchPageData("/products");

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(takePrefetchedPageData("/products")).toBeDefined();
  });

  it("does nothing at all without a browser", async () => {
    const fetchMock = respondWith();

    vi.stubGlobal("window", undefined);

    await prefetchPageData("/products");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(takePrefetchedPageData("/products")).toBeUndefined();
  });
});

describe("takePrefetchedPageData", () => {
  it("returns undefined for a URL nobody prefetched", () => {
    expect(takePrefetchedPageData("/never-hovered")).toBeUndefined();
  });

  /*
    CONSUMING, not peeking. One hover buys one saved round trip: serving the
    same payload to a second navigation doubles the window in which it can be
    stale, for a saving the user never noticed the first time.
  */
  it("consumes the entry, so a second navigation fetches fresh", async () => {
    respondWith();

    await prefetchPageData("/products");

    expect(takePrefetchedPageData("/products")).toBeDefined();
    expect(takePrefetchedPageData("/products")).toBeUndefined();
  });
});

describe("the bound", () => {
  it(`keeps at most ${DEFAULT_PREFETCH_CACHE_LIMIT} entries, dropping the oldest first`, async () => {
    respondWith();

    for (let index = 0; index <= DEFAULT_PREFETCH_CACHE_LIMIT; index++) {
      await prefetchPageData(`/page-${index}`);
    }

    // The first URL hovered is the one evicted; the last is still there.
    expect(takePrefetchedPageData("/page-0")).toBeUndefined();
    expect(takePrefetchedPageData(`/page-${DEFAULT_PREFETCH_CACHE_LIMIT}`)).toBeDefined();
  });
});

describe("expiry", () => {
  it("serves an entry inside the TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    respondWith();

    await prefetchPageData("/products");

    vi.setSystemTime(DEFAULT_PREFETCH_TTL_MS - 1);

    expect(takePrefetchedPageData("/products")).toBeDefined();
  });

  it("refuses an entry older than the TTL, because a stale page is a wrong page", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    respondWith();

    await prefetchPageData("/products");

    vi.setSystemTime(DEFAULT_PREFETCH_TTL_MS + 1);

    expect(takePrefetchedPageData("/products")).toBeUndefined();
  });

  it("re-fetches a URL whose cached entry has expired", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetchMock = respondWith();

    await prefetchPageData("/products");

    vi.setSystemTime(DEFAULT_PREFETCH_TTL_MS + 1);

    await prefetchPageData("/products");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("takeOrJoinPrefetchedPageData", () => {
  it("returns a cached payload synchronously and consumes it", async () => {
    respondWith();

    await prefetchPageData("/products");

    const taken = takeOrJoinPrefetchedPageData("/products");

    expect(taken).not.toBeInstanceOf(Promise);
    expect(taken).toEqual({ type: "payload", payload: PAYLOAD, url: "/products" });
    expect(takeOrJoinPrefetchedPageData("/products")).toBeUndefined();
  });

  it("joins a prefetch still in flight, so the click sends no second request", async () => {
    const fetchMock = respondWith();
    const pending = prefetchPageData("/products");

    const joined = takeOrJoinPrefetchedPageData("/products");

    expect(joined).toBeInstanceOf(Promise);
    expect(await joined).toEqual({ type: "payload", payload: PAYLOAD, url: "/products" });

    await pending;

    expect(fetchMock).toHaveBeenCalledOnce();
    // Spent by the join: a second navigation goes to the network.
    expect(takeOrJoinPrefetchedPageData("/products")).toBeUndefined();
  });

  it("lets only one navigation join the same prefetch", () => {
    respondWith();
    void prefetchPageData("/products");

    expect(takeOrJoinPrefetchedPageData("/products")).toBeInstanceOf(Promise);
    expect(takeOrJoinPrefetchedPageData("/products")).toBeUndefined();
  });

  it("resolves a joined prefetch to undefined when the cache is cleared meanwhile", async () => {
    respondWith();
    void prefetchPageData("/products");

    const joined = takeOrJoinPrefetchedPageData("/products");

    clearPrefetchCache();

    expect(await joined).toBeUndefined();
  });

  it("resolves a joined prefetch to undefined when it must hard-navigate", async () => {
    respondWith({ status: 404 });
    void prefetchPageData("/missing");

    expect(await takeOrJoinPrefetchedPageData("/missing")).toBeUndefined();
  });

  it("cancels a hover prefetch still waiting out its delay", async () => {
    vi.useFakeTimers();

    const fetchMock = respondWith();

    schedulePrefetchPageData("/products");

    expect(takeOrJoinPrefetchedPageData("/products")).toBeUndefined();

    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS * 2);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("hover intent", () => {
  it("prefetches once the pointer has rested for the delay", async () => {
    vi.useFakeTimers();

    const fetchMock = respondWith();

    schedulePrefetchPageData("/products");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS - 1);

    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sends nothing when the pointer leaves first", async () => {
    vi.useFakeTimers();

    const fetchMock = respondWith();

    schedulePrefetchPageData("/products");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS / 2);
    cancelScheduledPrefetch("/products");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS * 2);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("page chunk warming", () => {
  it("waits for the server when the browser cannot use a named hint", async () => {
    const { open } = holdRequests();
    const warm = vi.fn();
    const disconnect = connectPrefetchChunkWarmer(warm);
    try {
      const work = prefetchPageData("/products", ["inventory.list", "/assets/inventory.js"]);
      expect(warm).not.toHaveBeenCalled();
      open[0]!.settle();
      await work;
      expect(warm).toHaveBeenCalledExactlyOnceWith("products.list");
    } finally {
      disconnect();
    }
  });

  it("retains prefetched data if the chunk warmer throws", async () => {
    respondWith();
    const disconnect = connectPrefetchChunkWarmer(() => {
      throw new Error("offline");
    });
    try {
      await prefetchPageData("/products");
      expect(takePrefetchedPageData("/products")?.payload).toEqual(PAYLOAD);
    } finally {
      disconnect();
    }
  });
  it("asks the connected warmer for the prefetched page's chunk", async () => {
    respondWith();

    const warm = vi.fn();
    const disconnect = connectPrefetchChunkWarmer(warm);

    await prefetchPageData("/products");
    disconnect();

    expect(warm).toHaveBeenCalledExactlyOnceWith("products.list");
  });

  it("warms nothing for a result the navigation would hard-navigate", async () => {
    respondWith({ status: 404 });

    const warm = vi.fn();
    const disconnect = connectPrefetchChunkWarmer(warm);

    await prefetchPageData("/missing");
    disconnect();

    expect(warm).not.toHaveBeenCalled();
  });
});

/**
 * A fetch that stays open until the test settles it, and records its abort
 * signal, so the cap and the aborts can be observed.
 */
function holdRequests() {
  const open: Array<{ url: string; signal: AbortSignal; settle: () => void }> = [];

  const fetchMock = vi.fn(
    (url: string, init: RequestInit) =>
      new Promise((resolve, reject) => {
        const signal = init.signal as AbortSignal;

        signal.addEventListener("abort", () => reject(new Error("aborted")));

        open.push({
          url,
          signal,
          settle: () =>
            resolve({
              ok: true,
              status: 200,
              headers: new Headers({ "content-type": "application/json" }),
              url,
              text: async () => stringify(PAYLOAD),
            }),
        });
      }),
  );

  vi.stubGlobal("fetch", fetchMock);

  return { open, fetchMock };
}

describe("hover timers and clearPrefetchCache", () => {
  it("sends nothing for a hover timer scheduled before the clear", async () => {
    vi.useFakeTimers();

    const fetchMock = respondWith();

    schedulePrefetchPageData("/products");
    clearPrefetchCache();

    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS + 10);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the in-flight cap", () => {
  it("opens at most DEFAULT_PREFETCH_MAX_IN_FLIGHT requests and starts queued ones as slots free", async () => {
    const { open, fetchMock } = holdRequests();

    const all = ["/a", "/b", "/c", "/d"].map((url) => prefetchPageData(url));

    await Promise.resolve();

    expect(DEFAULT_PREFETCH_MAX_IN_FLIGHT).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    open[0]!.settle();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    open[1]!.settle();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

    open[2]!.settle();
    open[3]!.settle();
    await Promise.all(all);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/a", "/b", "/c", "/d"]);
  });

  it("drops a queued prefetch whose trigger is cancelled, without sending it", async () => {
    const { open, fetchMock } = holdRequests();

    const all = ["/a", "/b", "/c"].map((url) => prefetchPageData(url));

    await Promise.resolve();
    cancelScheduledPrefetch("/c");
    await all[2];

    open[0]!.settle();
    open[1]!.settle();
    await Promise.all(all);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts started requests and drops queued ones when the cache is cleared", async () => {
    const { open, fetchMock } = holdRequests();

    const all = ["/a", "/b", "/c"].map((url) => prefetchPageData(url));

    await Promise.resolve();
    clearPrefetchCache();

    await expect(Promise.all(all)).resolves.toBeDefined();

    expect(open.map((request) => request.signal.aborted)).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(takePrefetchedPageData("/a")).toBeUndefined();
  });

  it("gives slots back after a clear, so a new prefetch is not held back", async () => {
    const { fetchMock } = holdRequests();

    void prefetchPageData("/a");
    void prefetchPageData("/b");
    await Promise.resolve();
    clearPrefetchCache();

    void prefetchPageData("/c");
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("lets a click join a queued prefetch at once, neither queued nor aborted", async () => {
    const { open, fetchMock } = holdRequests();

    void prefetchPageData("/a");
    void prefetchPageData("/b");
    void prefetchPageData("/c");
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const joined = takeOrJoinPrefetchedPageData("/c") as Promise<unknown>;

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(3);

    clearPrefetchCache();

    expect(open[2]!.signal.aborted).toBe(false);

    open[2]!.settle();

    // The clear made the result stale: the click gets nothing and fetches for itself.
    await expect(joined).resolves.toBeUndefined();
  });

  it("stops counting a joined request against the cap", async () => {
    const { fetchMock } = holdRequests();

    void prefetchPageData("/a");
    void prefetchPageData("/b");
    void prefetchPageData("/c");
    await Promise.resolve();

    void takeOrJoinPrefetchedPageData("/a");
    await Promise.resolve();

    // The slot /a held went to the queued /c.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("Save-Data", () => {
  it("sends nothing from prefetchPageData or a hover timer when Save-Data is on", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { connection: { saveData: true } });

    const fetchMock = respondWith();

    await prefetchPageData("/products");
    schedulePrefetchPageData("/products");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_HOVER_DELAY_MS + 10);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prefetches when the browser has no navigator.connection", async () => {
    vi.stubGlobal("navigator", {});

    const fetchMock = respondWith();

    await prefetchPageData("/products");

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

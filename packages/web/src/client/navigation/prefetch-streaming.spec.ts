import { stringify } from "devalue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPageData } from "./fetch-page-data";
import {
  clearPrefetchCache,
  invalidatePrefetchTags,
  prefetchPageData,
  resetPrefetchCache,
  takeOrJoinPrefetchedPageData,
  takePrefetchedPageData,
} from "./prefetch";
import {
  DEFAULT_PREFETCH_CACHE_LIMIT,
  DEFAULT_PREFETCH_MAX_IN_FLIGHT,
  DEFAULT_PREFETCH_TTL_MS,
} from "./prefetch-config";

/**
 * A prefetched response whose body is still streaming deferred values is still
 * an open request: it holds its slot under the cap, an unclaimed one is aborted
 * by a clear, an eviction or an expiry, and one a navigation has claimed is
 * never aborted by any of them.
 */

type StreamHandle = {
  url: string;
  signal: AbortSignal;
  push: (chunk: string) => void;
  close: () => void;
  /** Breaks the body, as a dropped connection would; a no-op once it has ended. */
  fail: () => void;
};

const encoder = new TextEncoder();

function firstLine(name: string): string {
  return `${stringify({
    appData: {},
    layoutData: {},
    pageData: { greeting: "hi" },
    shared: {},
    name,
    locale: "en",
    translations: {},
    deferred: ["reviews"],
    live: { tags: ["products"] },
  })}\n`;
}

function deferredLine(value: unknown): string {
  return `${JSON.stringify({ defer: "reviews", settlement: stringify({ ok: true, value }) })}\n`;
}

const handles: StreamHandle[] = [];
const unhandled: unknown[] = [];

function onUnhandled(reason: unknown): void {
  unhandled.push(reason);
}

/** Every URL answers with a controllable NDJSON stream, except `/plain*` (plain JSON). */
function stubFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url.startsWith("/plain")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        url: "",
        text: async () =>
          stringify({
            appData: {},
            layoutData: {},
            pageData: {},
            shared: {},
            name: url,
            locale: "en",
            translations: {},
          }),
      };
    }

    let controller!: ReadableStreamDefaultController<Uint8Array>;

    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });

    const signal = init.signal as AbortSignal;

    signal.addEventListener("abort", () => {
      try {
        controller.error(new Error("aborted"));
      } catch {
        // already closed
      }
    });

    handles.push({
      url,
      signal,
      push: (chunk) => controller.enqueue(encoder.encode(chunk)),
      close: () => controller.close(),
      fail: () => {
        try {
          controller.error(new Error("test ended"));
        } catch {
          // already closed
        }
      },
    });

    return {
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/x-ndjson" }),
      url: "",
      body,
    };
  });

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await vi.advanceTimersByTimeAsync(0);
}

function handleFor(url: string): StreamHandle {
  const handle = handles.find((candidate) => candidate.url === url);

  if (handle === undefined) throw new Error(`no request was sent for ${url}`);

  return handle;
}

/** Start a prefetch and deliver its first line, leaving the body open. */
async function openStream(url: string): Promise<void> {
  void prefetchPageData(url);
  await flush();
  handleFor(url).push(firstLine(url));
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {});
  handles.length = 0;
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);
  resetPrefetchCache();
});

afterEach(async () => {
  resetPrefetchCache();
  // End every body still open (a claimed one survives the reset) while the
  // stubbed window is still there, so no reader settles after the next test began.
  for (const handle of handles) handle.fail();
  await flush();
  process.off("unhandledRejection", onUnhandled);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a prefetch is open until its body is complete", () => {
  it("a tag event discards speculative streams but leaves a taken response alone", async () => {
    stubFetch();
    await openStream("/a");
    await openStream("/b");
    const taken = takePrefetchedPageData("/b");
    invalidatePrefetchTags(["news"]);
    await flush();
    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(takePrefetchedPageData("/a")).toBeUndefined();
    expect(taken).toBeDefined();
    expect(handleFor("/b").signal.aborted).toBe(false);
    handleFor("/b").push(deferredLine({ n: 1 }));
    handleFor("/b").close();
    await flush();
    expect(unhandled).toEqual([]);
  });

  it("makes the payload available at its first line, while the body is still open", async () => {
    stubFetch();

    let settled = false;

    void prefetchPageData("/a").then(() => {
      settled = true;
    });
    await flush();

    expect(settled).toBe(false);

    handleFor("/a").push(firstLine("/a"));
    await flush();

    expect(settled).toBe(true);

    const taken = takePrefetchedPageData("/a");

    expect(taken?.type).toBe("payload");
    expect(taken?.payload.name).toBe("/a");
  });

  it("keeps both slots held after the first lines, so a third prefetch queues until one body completes", async () => {
    const fetchMock = stubFetch();

    expect(DEFAULT_PREFETCH_MAX_IN_FLIGHT).toBe(2);

    await openStream("/a");
    await openStream("/b");

    void prefetchPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    handleFor("/a").push(deferredLine({ n: 1 }));
    handleFor("/a").close();
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/c");
  });
});

describe("clearPrefetchCache with streams in the air", () => {
  it("aborts unclaimed streams, frees their slots and raises no unhandled rejection", async () => {
    const fetchMock = stubFetch();

    await openStream("/a");
    await openStream("/b");

    clearPrefetchCache();
    await flush();

    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(handleFor("/b").signal.aborted).toBe(true);
    expect(takePrefetchedPageData("/a")).toBeUndefined();

    void prefetchPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(unhandled).toEqual([]);
  });

  it("drops a request queued behind two streams without sending it", async () => {
    const fetchMock = stubFetch();

    await openStream("/a");
    await openStream("/b");
    void prefetchPageData("/c");
    await flush();

    clearPrefetchCache();
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["/a", "/b"]);
  });

  it("does not abort a stream a click joined before its first line, and delivers its deferred value", async () => {
    stubFetch();

    void prefetchPageData("/a");
    await flush();

    const joined = takeOrJoinPrefetchedPageData("/a") as Promise<
      ReturnType<typeof takePrefetchedPageData>
    >;

    handleFor("/a").push(firstLine("/a"));
    await flush();

    const result = await joined;

    clearPrefetchCache();
    await flush();

    expect(handleFor("/a").signal.aborted).toBe(false);

    handleFor("/a").push(deferredLine({ n: 1 }));
    handleFor("/a").close();

    await expect(
      (result!.payload.pageData as { reviews: Promise<unknown> }).reviews,
    ).resolves.toEqual({
      n: 1,
    });
  });

  it("does not abort a streaming payload taken from the cache, frees its slot, and delivers its deferred value", async () => {
    const fetchMock = stubFetch();

    await openStream("/a");
    await openStream("/b");

    const taken = takeOrJoinPrefetchedPageData("/a") as ReturnType<typeof takePrefetchedPageData>;

    expect(taken?.type).toBe("payload");

    // The claimed stream no longer counts: a third prefetch starts.
    void prefetchPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);

    clearPrefetchCache();
    await flush();

    expect(handleFor("/a").signal.aborted).toBe(false);
    expect(handleFor("/b").signal.aborted).toBe(true);

    // Not even the expiry of the cache entry it came from touches it.
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_TTL_MS + 1);

    expect(handleFor("/a").signal.aborted).toBe(false);

    handleFor("/a").push(deferredLine({ n: 2 }));
    handleFor("/a").close();

    await expect(
      (taken!.payload.pageData as { reviews: Promise<unknown> }).reviews,
    ).resolves.toEqual({
      n: 2,
    });
  });
});

describe("eviction and expiry of streaming entries", () => {
  it("aborts an unclaimed stream when its cache entry is evicted", async () => {
    stubFetch();

    await openStream("/a");

    for (let i = 0; i < DEFAULT_PREFETCH_CACHE_LIMIT; i += 1) {
      await prefetchPageData(`/plain-${i}`);
    }

    await flush();

    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(takePrefetchedPageData("/a")).toBeUndefined();
    expect(unhandled).toEqual([]);
  });

  it("aborts an unclaimed stream when its cache entry expires", async () => {
    stubFetch();

    await openStream("/a");

    await vi.advanceTimersByTimeAsync(DEFAULT_PREFETCH_TTL_MS + 1);

    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(takePrefetchedPageData("/a")).toBeUndefined();
    expect(unhandled).toEqual([]);
  });

  it("aborts the stream of an expired entry that is read after its expiry", async () => {
    stubFetch();

    await openStream("/a");

    // Expired by the clock but read before the timer ran.
    vi.setSystemTime(Date.now() + DEFAULT_PREFETCH_TTL_MS + 1);

    expect(takePrefetchedPageData("/a")).toBeUndefined();
    expect(handleFor("/a").signal.aborted).toBe(true);
  });
});

describe("a claimed stream belongs to the navigation that claimed it", () => {
  it("is aborted with the navigation's signal when the page was taken from the cache", async () => {
    stubFetch();

    await openStream("/a");

    const navigation = new AbortController();
    const taken = takeOrJoinPrefetchedPageData("/a", navigation.signal);

    expect(taken).toBeDefined();
    expect(handleFor("/a").signal.aborted).toBe(false);

    // A newer navigation takes over.
    navigation.abort();
    await flush();

    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it("is aborted with the navigation's signal when the click joined it before its first line", async () => {
    stubFetch();

    void prefetchPageData("/a");
    await flush();

    const navigation = new AbortController();
    const joined = takeOrJoinPrefetchedPageData("/a", navigation.signal) as Promise<
      ReturnType<typeof takePrefetchedPageData>
    >;

    handleFor("/a").push(firstLine("/a"));
    await flush();
    await joined;

    navigation.abort();
    await flush();

    expect(handleFor("/a").signal.aborted).toBe(true);
    expect(unhandled).toEqual([]);
  });
});

describe("a navigation's own request", () => {
  it("is sent at once while two prefetch streams hold both slots", async () => {
    const fetchMock = stubFetch();

    await openStream("/a");
    await openStream("/b");
    void prefetchPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    // What the navigation runtime calls when nothing was prefetched for the URL.
    void fetchPageData("/d", new AbortController().signal);
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/d");
  });

  it("takes a queued prefetch out of the queue and sends it at once when the click joins it", async () => {
    const fetchMock = stubFetch();

    await openStream("/a");
    await openStream("/b");
    void prefetchPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    void takeOrJoinPrefetchedPageData("/c");
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/c");
  });
});

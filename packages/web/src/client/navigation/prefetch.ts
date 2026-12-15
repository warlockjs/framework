/**
 * Speculative page data, fetched on hover and spent on the click that follows.
 *
 * A prefetch is a GUESS. The user pointed at a link; they may never click it.
 * Everything about this module follows from that one fact:
 *
 *   - it never reports a failure — nobody asked for this request, so nobody may
 *     be told it failed. A failed prefetch leaves the cache empty and the click
 *     fetches for real, which is the behaviour we had before this file existed.
 *   - it never delays a click. `prefetchPageData` is fire-and-forget; the
 *     navigation path reads the cache synchronously, and a click that lands
 *     while the prefetch is still in the air JOINS that request instead of
 *     sending the same one a second time (`takeOrJoinPrefetchedPageData`).
 *   - it is BOUNDED and it EXPIRES. A cached payload is a copy of a page that
 *     may already have changed, so it may only be served while it is very
 *     probably still true.
 *
 * ## The read side is deliberately separate from the write side
 *
 * `<Link>` writes (on hover); the navigation runtime reads (on click). Neither
 * knows about the other — they share a URL, and this module is the only thing
 * between them. That is what lets prefetch be added without touching the
 * navigation state machine.
 */
import type { PageDataResult } from "./fetch-page-data";
import { fetchPageData } from "./fetch-page-data";
import { preloadPrefetchModules, type PrefetchModuleHint } from "./prefetch-module-hints";

/** A prefetch result worth keeping — only ever a successful payload. */
export type PrefetchedPageData = Extract<PageDataResult, { type: "payload" }>;

/**
 * How many pages may be held at once.
 *
 * Ten, because the working set this serves is "links the pointer has crossed in
 * the last few seconds", which is small by construction — a nav bar, a card
 * grid the user is scanning. A page payload is loader data, not markup, but it
 * is still measured in tens of kilobytes, so an unbounded map on a long-lived
 * SPA session is a slow leak with no upper edge. Ten covers scanning a menu and
 * costs at most a few hundred kilobytes in the worst case.
 *
 * Eviction is by INSERTION ORDER, not by recency: an entry here is written once
 * and read at most once, so there is no recency to track — the oldest guess is
 * always the one least likely to be spent.
 */
export const PREFETCH_CACHE_LIMIT = 10;

/**
 * How long a cached payload may be served, in milliseconds.
 *
 * Thirty seconds. This is a SAFETY bound and not a performance knob: the
 * interval this feature exists to cover is hover-to-click, which is well under
 * a second, and every millisecond beyond that is pure staleness risk. A payload
 * served after the user has changed the data behind it renders a wrong page —
 * silently, and with no way for them to tell. Thirty seconds is long enough
 * that a hesitant click still hits, and short enough that no realistic
 * "navigate away, mutate something, come back" flow can complete inside it.
 */
export const PREFETCH_TTL_MS = 30_000;

/**
 * How long the pointer must rest on a link before its prefetch starts, in
 * milliseconds. A pointer sweeping across a menu crosses each link in less
 * than this, so a sweep costs no requests; a pointer heading for a click
 * settles well within it. Focus does not wait: a keyboard user who tabs to a
 * link has already chosen it.
 */
export const PREFETCH_HOVER_DELAY_MS = 65;

/**
 * How many SPECULATIVE prefetch requests may be open at the same time.
 *
 * Two, because a prefetch is a guess and the page the user actually opens is
 * not a guess: a speculative request that holds one of the browser's few
 * connections to the origin (six per host over HTTP/1.1) competes with the real
 * navigation, the page's own data calls and its assets. Two covers the common
 * "pointer moves from one link to the next" overlap while leaving the rest of
 * the connections to the user. A request over the cap is QUEUED, first in first
 * out, and starts when a slot frees; it is dropped from the queue, without
 * ever sending, if its trigger is cancelled (the pointer left) or the cache is
 * cleared first.
 *
 * A prefetch a navigation has JOINED is no longer a guess: it is neither held
 * back by this cap nor counted against it.
 */
export const PREFETCH_MAX_IN_FLIGHT = 2;

type CacheEntry = {
  result: PrefetchedPageData;
  /** `Date.now()` at which this entry stops being servable. */
  expiresAt: number;
  /**
   * The request behind this payload while its body is still streaming and no
   * navigation has claimed it; evicting or expiring the entry aborts it.
   */
  stream?: InFlightPrefetch;
};

/**
 * Insertion-ordered by `Map` contract, which is what makes eviction a `keys()
 * .next()` and not a bookkeeping structure.
 */
const cache = new Map<string, CacheEntry>();

/** A prefetch still in the air; `claimed` once a navigation joined it. */
type InFlightPrefetch = {
  promise: Promise<PrefetchedPageData | undefined>;
  claimed: boolean;
  /** Aborts the request when a clear discards it. */
  controller: AbortController;
  /** Whether the request has been sent (a queued entry has not). */
  started: boolean;
  /** Whether this entry currently holds one of the {@link PREFETCH_MAX_IN_FLIGHT} slots. */
  counted: boolean;
  /** Sends the request now; used by the queue and by a joining click. */
  begin: () => void;
  /** Resolves a queued entry to `undefined` without ever sending it. */
  drop: () => void;
  /** Whether the response body is still being read (the payload is already out). */
  streaming: boolean;
  /** Aborts an unclaimed stream once its cache entry expires. */
  expiryTimer?: ReturnType<typeof setTimeout>;
};

/**
 * URLs with a request already in the air. Repeated `mouseenter` events on the
 * same anchor are the norm, not the exception — a pointer crossing a link fires
 * as the user's hand settles — and without this each one would be its own
 * request for the same page. Kept as the request's promise, so a click that
 * lands before the answer can wait for it instead of asking again.
 */
const inFlight = new Map<string, InFlightPrefetch>();

/** Prefetches waiting for a free slot under {@link PREFETCH_MAX_IN_FLIGHT}, oldest first. */
const queue: InFlightPrefetch[] = [];

/**
 * Unclaimed prefetches past their first line whose body is still streaming.
 * They keep their slot and stay reachable here, so a clear, an eviction or an
 * expiry can abort them; a navigation that claims one removes it.
 */
const streams = new Set<InFlightPrefetch>();

/** Speculative requests currently holding a slot. */
let activeCount = 0;

/** Hover prefetches waiting out {@link PREFETCH_HOVER_DELAY_MS}. */
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Warms a confirmed page's chunk when its prefetch lacked a modulepreload hint.
 * The navigation runtime connects it when it mounts.
 */
let warmPageChunk: ((name: string) => void) | undefined;

/**
 * Connect (or, with `undefined`, disconnect) the page-chunk warmer the
 * navigation runtime provides. Returns the disconnect.
 */
export function connectPrefetchChunkWarmer(
  warmer: ((name: string) => void) | undefined,
): () => void {
  warmPageChunk = warmer;

  return () => {
    if (warmPageChunk === warmer) warmPageChunk = undefined;
  };
}

/**
 * Bumped by every {@link clearPrefetchCache}. A request that started before a
 * clear resolves into a world the clear declared stale, so it must not be
 * written back.
 */
let generation = 0;

/**
 * Whether there is a browser to prefetch from.
 *
 * Called rather than assumed because `<Link>` is universal: the same module
 * graph is evaluated during a server render, where a speculative request would
 * be a request the server makes to itself for a page nobody is looking at.
 */
function isBrowser(): boolean {
  return typeof window !== "undefined";
}

/**
 * Whether the browser asks for reduced data use. Speculative requests are the
 * first thing to give up under Save-Data. Safe where there is no `navigator`
 * (server rendering) or no `navigator.connection` (most non-Chromium browsers).
 */
function isSaveDataOn(): boolean {
  if (typeof navigator === "undefined") return false;

  return (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

/** Give back an entry's slot, then start queued entries while slots are free. */
function releaseSlot(entry: InFlightPrefetch): void {
  if (entry.counted) {
    entry.counted = false;
    activeCount -= 1;
  }

  drainQueue();
}

/** Take a queued entry out of the queue; an entry that is not queued is left alone. */
function unqueue(entry: InFlightPrefetch): void {
  const index = queue.indexOf(entry);

  if (index !== -1) queue.splice(index, 1);
}

function drainQueue(): void {
  while (activeCount < PREFETCH_MAX_IN_FLIGHT && queue.length > 0) {
    const next = queue.shift()!;

    activeCount += 1;
    next.counted = true;
    next.begin();
  }
}

/**
 * Abort an unclaimed stream nobody will read: give back its slot now (not when
 * the aborted body settles) and cancel the request. A claimed stream belongs to
 * a navigation and is never touched.
 */
function discardStream(entry: InFlightPrefetch | undefined): void {
  if (entry === undefined || entry.claimed || !entry.streaming) return;

  streams.delete(entry);
  clearTimeout(entry.expiryTimer);
  entry.expiryTimer = undefined;

  if (entry.counted) {
    entry.counted = false;
    activeCount -= 1;
  }

  entry.controller.abort();
  drainQueue();
}

/**
 * A navigation takes ownership of a stream: it no longer counts, and no clear,
 * eviction or expiry aborts it. The navigation's own `signal` does, so a
 * claimed stream ends exactly when the navigation's own request would: when a
 * newer navigation, refresh or locale change takes over, or the runtime
 * unmounts.
 */
function claimStream(entry: InFlightPrefetch | undefined, signal?: AbortSignal): void {
  if (entry === undefined || entry.claimed) return;

  entry.claimed = true;
  streams.delete(entry);
  clearTimeout(entry.expiryTimer);
  entry.expiryTimer = undefined;
  followSignal(entry, signal);

  releaseSlot(entry);
}

/** Abort `entry`'s request when `signal` aborts (at once if it already has). */
function followSignal(entry: InFlightPrefetch, signal: AbortSignal | undefined): void {
  if (signal === undefined) return;

  if (signal.aborted) {
    entry.controller.abort();

    return;
  }

  signal.addEventListener("abort", () => entry.controller.abort(), { once: true });
}

function evictOldest(): void {
  const oldest = cache.entries().next();

  if (oldest.done === true) return;

  const [key, entry] = oldest.value;

  cache.delete(key);
  discardStream(entry.stream);
}

/**
 * The deferred values of a payload nobody may ever render reject when the
 * stream is aborted. Observing them keeps that from surfacing as an unhandled
 * rejection; a page that does render them still sees the rejection through its
 * own handlers.
 */
function observeDeferredValues(result: PrefetchedPageData): void {
  const { payload } = result;
  const pageData = payload.pageData as Record<string, unknown> | undefined;

  if (typeof pageData !== "object" || pageData === null) return;

  for (const key of payload.deferred ?? []) {
    const value = pageData[key] as { then?: unknown } | undefined;

    if (typeof value?.then === "function") {
      (value as PromiseLike<unknown>).then(undefined, () => undefined);
    }
  }
}

/**
 * Fetch a URL's page data ahead of the click, and cache it.
 *
 * NEVER REJECTS and never reports. The returned promise exists so a test can
 * await the speculative work; callers in the component tree discard it
 * (`void prefetchPageData(url)`) and must not await it — a click that waited on
 * a guess would be slower than one that never made it.
 *
 * The caller decides WHETHER a URL may be prefetched. This function does not
 * re-derive that: it has a URL and no way to tell an in-app path from a
 * cross-origin one it must never touch. `<Link>` gates on `isInApp`.
 */
export async function prefetchPageData(
  url: string,
  moduleHint?: PrefetchModuleHint,
): Promise<void> {
  if (!isBrowser() || isSaveDataOn()) return;

  if (inFlight.has(url)) return;

  cancelScheduledTimer(url);

  // A fresh entry means the answer is already here; an expired one is dropped
  // now so the fetch below can replace it.
  const cached = cache.get(url);

  if (cached !== undefined) {
    if (cached.expiresAt > Date.now()) return;

    cache.delete(url);
    discardStream(cached.stream);
  }

  const startedIn = generation;

  const entry: InFlightPrefetch = {
    promise: Promise.resolve(undefined),
    claimed: false,
    controller: new AbortController(),
    started: false,
    counted: false,
    begin: () => undefined,
    drop: () => undefined,
    streaming: false,
  };

  entry.promise = new Promise<PrefetchedPageData | undefined>((resolve) => {
    entry.begin = () => {
      entry.started = true;
      resolve(runPrefetch(url, entry, startedIn, moduleHint));
    };
    entry.drop = () => resolve(undefined);
  });

  inFlight.set(url, entry);

  if (activeCount < PREFETCH_MAX_IN_FLIGHT) {
    activeCount += 1;
    entry.counted = true;
    entry.begin();
  } else {
    queue.push(entry);
  }

  await entry.promise;
}

/**
 * The request behind {@link prefetchPageData}. Resolves to the payload, or
 * `undefined` for anything a navigation must not use (a failure, a
 * `hard-navigate`, a cache cleared meanwhile). Never rejects.
 */
async function runPrefetch(
  url: string,
  entry: InFlightPrefetch,
  startedIn: number,
  moduleHint?: PrefetchModuleHint,
): Promise<PrefetchedPageData | undefined> {
  // Whether the slot stays held past this function: only for a response whose
  // body is still streaming and that no navigation owns.
  let holdSlot = false;

  try {
    const pending = fetchPageData(url, entry.controller.signal);
    // Admission gates both requests. Modulepreload never evaluates the guessed
    // module or follows Vite's stylesheet preloads for its dynamic import.
    const warmed = preloadPrefetchModules(moduleHint);
    const result = await pending;

    /*
      `hard-navigate` is NOT cached. It is the signal that this URL needs a full
      page load — a 404, a redirect to an interstitial, a proxy that stripped
      the marker header. Caching it would mean the click either replays a
      failure or, worse, consults an entry that cannot be rendered. The click
      re-asks and gets the same answer, correctly, through the navigation path
      that already knows how to degrade.
    */
    if (result.type !== "payload") return undefined;

    // From here on the payload may be abandoned while its deferred values
    // are still arriving; see `observeDeferredValues`.
    observeDeferredValues(result);

    if (startedIn !== generation) {
      // A clear declared this payload stale and it will never be used, so its
      // stream must not keep reading (a joined entry is not aborted by the
      // clear itself, only here, once it is known to be discarded).
      if (result.bodyDone !== undefined) entry.controller.abort();

      return undefined;
    }

    if (result.bodyDone !== undefined) {
      entry.streaming = true;
      holdSlot = !entry.claimed;

      void result.bodyDone.then(() => {
        entry.streaming = false;
        streams.delete(entry);
        clearTimeout(entry.expiryTimer);
        entry.expiryTimer = undefined;
        releaseSlot(entry);
      });
    }

    // Retain the confirmed-data warmer for links without a usable hint.
    if (!warmed) {
      try {
        warmPageChunk?.(result.payload.name);
      } catch {
        // Speculative warming cannot discard the payload a click could use.
      }
    }

    // A navigation that joined this request takes the payload straight from
    // the promise; caching it as well would let a second click spend it again.
    if (!entry.claimed) {
      if (cache.size >= PREFETCH_CACHE_LIMIT) evictOldest();

      const cacheEntry: CacheEntry = {
        result,
        expiresAt: Date.now() + PREFETCH_TTL_MS,
        stream: holdSlot ? entry : undefined,
      };

      cache.set(url, cacheEntry);

      if (holdSlot) {
        streams.add(entry);

        // A cached payload that is never read expires without a read to notice
        // it, so a stream behind it is aborted by timer.
        entry.expiryTimer = setTimeout(() => {
          if (cache.get(url) === cacheEntry) cache.delete(url);

          discardStream(entry);
        }, PREFETCH_TTL_MS);
      }
    }

    return result;
  } catch {
    /*
      `fetchPageData` already converts every network failure into a
      `hard-navigate`, so reaching here means something unforeseen. It is
      swallowed anyway, deliberately and without a log: this request was
      speculative, the user never asked for it, and a console full of warnings
      about requests nobody made is how a helpful optimisation becomes noise
      that hides real errors.
    */
    return undefined;
  } finally {
    // In `finally` so a failed attempt does not poison the URL for the rest of
    // the session — the next hover is allowed to try again. Only this
    // request's own slot: after a clear, a newer prefetch may hold the URL.
    if (inFlight.get(url) === entry) inFlight.delete(url);

    if (!holdSlot) releaseSlot(entry);
  }
}

/**
 * Prefetch `url` once the pointer has rested on it for
 * {@link PREFETCH_HOVER_DELAY_MS}; {@link cancelScheduledPrefetch} (pointer
 * left) drops it before any request is made.
 */
export function schedulePrefetchPageData(url: string, moduleHint?: PrefetchModuleHint): void {
  if (!isBrowser() || isSaveDataOn() || scheduled.has(url)) return;

  scheduled.set(
    url,
    setTimeout(() => {
      scheduled.delete(url);
      void prefetchPageData(url, moduleHint);
    }, PREFETCH_HOVER_DELAY_MS),
  );
}

function cancelScheduledTimer(url: string): void {
  const timer = scheduled.get(url);

  if (timer === undefined) return;

  clearTimeout(timer);
  scheduled.delete(url);
}

/**
 * Drop a hover prefetch that has not started yet: one still waiting out its
 * delay, or one queued behind {@link PREFETCH_MAX_IN_FLIGHT}. A request already
 * sent is left to finish; a click may still use it.
 */
export function cancelScheduledPrefetch(url: string): void {
  cancelScheduledTimer(url);

  const pending = inFlight.get(url);

  if (pending === undefined || pending.started || pending.claimed) return;

  unqueue(pending);
  inFlight.delete(url);
  pending.drop();
}

/**
 * Take the prefetched payload for a URL, if there is a live one.
 *
 * CONSUMING: the entry is removed whether or not the caller ends up using it.
 * One hover buys one saved round trip. Serving the same payload to a second
 * navigation would double the window in which it can be wrong, in exchange for
 * a saving the user did not notice the first time.
 *
 * @param signal the taking navigation's abort signal. A payload whose body is
 * still streaming belongs to that navigation from now on and is aborted with it.
 * @returns the cached result, or `undefined` — in which case the caller fetches
 * exactly as it did before this module existed.
 */
export function takePrefetchedPageData(
  url: string,
  signal?: AbortSignal,
): PrefetchedPageData | undefined {
  const entry = cache.get(url);

  if (entry === undefined) return undefined;

  cache.delete(url);

  // Expiry is checked on READ, not on a timer: a timer would keep a
  // long-lived page waking up to clean a cache that is already bounded, and an
  // entry nobody reads costs nothing but the slot it is evicted from anyway.
  if (entry.expiresAt > Date.now()) {
    // The navigation now owns a body that is still streaming.
    claimStream(entry.stream, signal);

    return entry.result;
  }

  discardStream(entry.stream);

  return undefined;
}

/**
 * What a navigation spends instead of fetching: a live cached payload
 * (returned as-is, synchronously), or the promise of a prefetch still in the
 * air (joined — CLAIMED, so no other navigation can spend it, and it resolves
 * to `undefined` when it yields nothing usable). `undefined` when there is
 * neither; the caller then fetches. A hover prefetch still waiting out its
 * delay is cancelled, since the click is about to ask for the same page.
 *
 * `signal` is the navigation's own abort signal: a request it takes or joins is
 * aborted with it, exactly as the navigation's own `fetchPageData` call would
 * be, so a navigation that is overtaken leaves no prefetch stream open behind it.
 */
export function takeOrJoinPrefetchedPageData(
  url: string,
  signal?: AbortSignal,
): PrefetchedPageData | Promise<PrefetchedPageData | undefined> | undefined {
  // The timer only: a queued prefetch for this URL is joined below, not dropped.
  cancelScheduledTimer(url);

  const taken = takePrefetchedPageData(url, signal);

  if (taken !== undefined) return taken;

  const pending = inFlight.get(url);

  if (pending === undefined || pending.claimed) return undefined;

  pending.claimed = true;
  streams.delete(pending);
  followSignal(pending, signal);

  if (!pending.started) {
    // No longer a guess: leave the queue and send now, whatever the cap says.
    unqueue(pending);
    pending.begin();
  } else {
    // Already in the air: stop counting it against the cap.
    releaseSlot(pending);
  }

  return pending.promise;
}

/**
 * Drop everything. For tests, and for any caller that knows the cached pages
 * are now wrong — the module-level cache would otherwise outlive a suite and
 * leak into the next one.
 */
export function resetPrefetchCache(): void {
  clearPrefetchCache();
}

/**
 * Drop every prefetched payload, cancel every hover timer still waiting, drop
 * every queued prefetch and abort every speculative request still in the air.
 * Streams still delivering deferred values count as in the air: an unclaimed
 * one is aborted. A prefetch a navigation has already joined or taken is not
 * aborted: a joined request that has not answered yet has its result discarded
 * as before (the click fetches for itself), and once a navigation holds a
 * payload its deferred values keep arriving.
 *
 * Called by the runtime after `refresh()`, a locale change and a form/action
 * submission, because each of them makes cached loader data and `shared`
 * snapshots wrong. Public: call it after a mutation or logout the runtime
 * cannot see.
 */
export function clearPrefetchCache(): void {
  invalidatePrefetchTags([]);
}

/**
 * Retain only complete, unexpired results with known, disjoint dependencies.
 * Unknown dependencies, queued work and unclaimed streams are discarded.
 * An empty or invalid tag list means the scope is unknown, so clear everything.
 */
export function invalidatePrefetchTags(tags: readonly string[]): void {
  const affected =
    tags.length > 0 && tags.every((tag) => tag.trim() !== "") ? new Set(tags) : undefined;
  generation += 1;

  for (const timer of scheduled.values()) clearTimeout(timer);

  scheduled.clear();

  // Requests and the queue first: a stream aborted below gives back its slot,
  // and a slot given back starts the next queued request, which this clear
  // must drop unsent rather than send and abort.
  for (const entry of inFlight.values()) {
    if (entry.claimed) continue;

    if (entry.started) {
      // The slot is given back now, not when the aborted request settles, so
      // a request started right after the clear is not held back by one that
      // is already cancelled.
      if (entry.counted) {
        entry.counted = false;
        activeCount -= 1;
      }

      entry.controller.abort();
    } else {
      entry.drop();
    }
  }

  queue.length = 0;
  inFlight.clear();

  const now = Date.now();
  for (const [url, cached] of cache) {
    const dependencies = cached.result.payload.live?.tags;
    if (
      affected &&
      !cached.result.redirected &&
      cached.stream === undefined &&
      cached.expiresAt > now &&
      dependencies?.length &&
      dependencies.every((tag) => !affected.has(tag))
    )
      continue;

    cache.delete(url);
    discardStream(cached.stream);
  }

  // Streams whose payload was never cached (none today) are reached here too.
  for (const stream of [...streams]) discardStream(stream);
}

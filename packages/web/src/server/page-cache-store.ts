/**
 * Get/set orchestration for the server-side page cache, on top of
 * `@warlock.js/cache`'s tag mechanism (`driver.tags(tags).set/.get/.invalidate`
 * — `cache/src/tagged-cache.ts`). `@warlock.js/cache` itself is reached only
 * through `page-cache-driver.ts`'s lazy loader — this module never imports it
 * statically.
 *
 * Every read and write goes through the page cache's own driver instance
 * (`page-cache-store-driver.ts`) under its fixed namespace
 * (`page-cache-namespace.ts`), never the app's request-scoped `globalPrefix`.
 */
import { prerenderWorker } from "./prerender-store";
import type { PageCacheRefresh } from "./page-cache-flight";
import { namespacePageCacheKey, namespacePageCacheTags } from "./page-cache-namespace";
import { peekPageCacheStore, resolvePageCacheStoreDriver } from "./page-cache-store-driver";

/** What a stored entry holds — enough to replay a HIT without re-rendering. */
export type StoredPageCacheEntry = {
  /** The response body — the full HTML document, or the devalue JSON string. */
  body: string;
  /** Absolute end of freshness for routes allowing stale responses. */
  freshUntil?: number;
  /** Identity of the write that published this stale-while-revalidate entry. */
  refreshId?: string;
  status: number;
  contentType: string;
  /** Whether the page called `defer()`, replayed as `Vary: User-Agent` on a HIT. */
  usesDefer: boolean;
  /**
   * Non-cookie headers the MISS committed (`X-Robots-Tag`, `Link`,
   * `Content-Language`, custom ones), replayed on a HIT. Absent on entries
   * written before this field existed.
   */
  headers?: Record<string, string>;
  /** Weak entity tag of `body`, answered on a HIT and compared with `If-None-Match`. */
  etag?: string;
  /** `body` compressed once at store time (base64), when `http.compression` is on. */
  encoded?: { gzip?: string; br?: string };
};

// In dev, HTTP handlers and the renderer can live in separate module graphs.
// Share the invalidation barrier the same way as the page cache driver.
const INVALIDATION_SLOT = Symbol.for("warlock.web.pageCacheInvalidation");
type Invalidation = {
  generation: number;
  active: number;
  refreshWrites: Set<Promise<void>>;
};
const host = globalThis as typeof globalThis & { [INVALIDATION_SLOT]?: Invalidation };
const invalidation = (host[INVALIDATION_SLOT] ??= {
  generation: 0,
  active: 0,
  refreshWrites: new Set(),
});

export function pageCacheInvalidationGeneration(): number {
  return invalidation.generation;
}

export function matchesPageRefresh(
  refresh: PageCacheRefresh,
  entry: StoredPageCacheEntry | null | undefined,
): boolean {
  return (
    invalidation.active === 0 &&
    refresh.generation === invalidation.generation &&
    !refresh.signal.aborted &&
    entry !== undefined &&
    entry !== null &&
    entry.freshUntil !== undefined &&
    entry.freshUntil === refresh.entry.freshUntil &&
    Date.now() < entry.freshUntil + (refresh.cache.staleWhileRevalidate ?? 0) * 1000 &&
    entry.refreshId === refresh.entry.refreshId &&
    (entry.refreshId !== undefined || entry.body === refresh.entry.body)
  );
}

export async function withPageCacheInvalidation<T>(invalidate: () => Promise<T>): Promise<T> {
  invalidation.generation++;
  invalidation.active++;
  try {
    // Let already-started commits finish before removing their tagged entries.
    // Refreshes still loading, serializing or encoding will fail the barrier.
    await Promise.allSettled(invalidation.refreshWrites);
    return await invalidate();
  } finally {
    invalidation.generation++;
    invalidation.active--;
  }
}

/**
 * Reads a stored entry. Returns `undefined` on a miss — `@warlock.js/cache`
 * itself answers a miss with `null`, normalised here so callers only ever
 * deal with `undefined`.
 *
 * The entry is READ-ONLY. It is read with `{ clone: false }`, so on the
 * in-memory drivers it is the stored object itself, not a copy (a
 * `structuredClone` of the whole document per hit, about 10 us). The HIT path
 * (`page-route-handler/serve-page-cache-hit.ts`, the stale refresh in
 * `page-cache-flight.ts`, `matchesPageRefresh`) only reads it; a caller that
 * needs to change it must copy it first.
 */
export async function getPageCacheEntry(
  key: string,
): Promise<Readonly<StoredPageCacheEntry> | undefined> {
  if (prerenderWorker()) return undefined;
  const { driver, namespace } = await resolvePageCacheStoreDriver();
  const value = await driver.get<StoredPageCacheEntry>(namespacePageCacheKey(namespace, key), {
    clone: false,
  });

  return value ?? undefined;
}

/**
 * {@link getPageCacheEntry} without a promise whenever the answer is already
 * in memory: the store was built by an earlier request and the driver is an
 * in-memory one that can read synchronously. Otherwise (first request, a
 * switched driver, redis/pg/file, a registered `hit`/`miss` listener) it
 * returns the same promise `getPageCacheEntry` does. Callers check
 * `instanceof Promise` and await only then; a promise is never an entry.
 */
export function readPageCacheEntry(
  key: string,
):
  | Readonly<StoredPageCacheEntry>
  | undefined
  | Promise<Readonly<StoredPageCacheEntry> | undefined> {
  if (prerenderWorker()) return undefined;

  const store = peekPageCacheStore();
  const driver = store?.driver as
    | { getSync?: (key: string, options: { clone: false }) => unknown }
    | undefined;

  if (store !== undefined && typeof driver?.getSync === "function") {
    const value = driver.getSync(namespacePageCacheKey(store.namespace, key), { clone: false });

    if (value !== undefined) return (value as StoredPageCacheEntry | null) ?? undefined;
  }

  return getPageCacheEntry(key);
}

/**
 * Writes an entry under the given tags, so `invalidatePageCache(tags)` can
 * evict it early. `ttl` is in seconds, matching `PageCacheOptIn.ttl`/`maxAge`.
 */
export async function setPageCacheEntry(
  key: string,
  entry: StoredPageCacheEntry,
  ttl: number,
  tags: string[],
  refresh?: PageCacheRefresh,
): Promise<boolean> {
  const { driver, namespace } = await resolvePageCacheStoreDriver();
  const storeKey = namespacePageCacheKey(namespace, key);
  if (
    refresh !== undefined &&
    !matchesPageRefresh(refresh, await driver.get<StoredPageCacheEntry>(storeKey, { clone: false }))
  ) {
    return false;
  }

  const write = Promise.resolve().then(async () => {
    await driver.tags(namespacePageCacheTags(namespace, tags)).set(storeKey, entry, ttl);
  });
  if (refresh !== undefined) invalidation.refreshWrites.add(write);
  try {
    await write;
    return true;
  } finally {
    if (refresh !== undefined) invalidation.refreshWrites.delete(write);
  }
}

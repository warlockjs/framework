/**
 * The `pageCache.renderWaitTimeout` config key, beside `pageCache.maxEntriesPerRoute`
 * (`src/config/pageCache.ts`, read through `config.key` like
 * `./page-cache-route-cap.ts`): how long a page render may hold the cache slot
 * for its key.
 *
 * ```ts
 * // src/config/pageCache.ts
 * export default {
 *   // Milliseconds a render may hold the slot for its key before requests waiting on it
 *   // render for themselves, and before a background refresh is aborted. Default 30000.
 *   renderWaitTimeout: 30_000,
 * };
 * ```
 *
 * `pageCache.maxBackgroundRefreshes` sits beside it: how many stale-page refreshes may run at
 * once in one process (default 16, a positive integer), and `pageCache.failureLogInterval`
 * (milliseconds, default 60000) is the shortest gap between two logged cache backend failures.
 * All three are validated, and read once per
 * process, the first time they are used.
 *
 * ```ts
 * export default {
 *   // Background refreshes of stale pages that may run at once. Default 16.
 *   maxBackgroundRefreshes: 16,
 * };
 * ```
 */
import { config } from "@warlock.js/core";
import { resolveConfigInteger } from "./config-number";

/** Milliseconds a render may hold its cache slot before followers stop waiting. */
export const DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS = 30_000;

/**
 * Validate a `pageCache.renderWaitTimeout` value (milliseconds, a positive integer)
 * and fall back to {@link DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS}.
 *
 * @throws TypeError naming the key and the value received.
 */
export function resolvePageCacheRenderWaitTimeout(value: unknown): number {
  return resolveConfigInteger("pageCache.renderWaitTimeout", value, {
    min: 1,
    unit: "milliseconds",
    fallback: DEFAULT_PAGE_CACHE_RENDER_WAIT_TIMEOUT_MS,
  });
}

/** Background page refreshes that may run at once in one process. */
export const DEFAULT_PAGE_CACHE_MAX_BACKGROUND_REFRESHES = 16;

/**
 * Validate a `pageCache.maxBackgroundRefreshes` value (a positive integer) and fall back to
 * {@link DEFAULT_PAGE_CACHE_MAX_BACKGROUND_REFRESHES}.
 *
 * @throws TypeError naming the key and the value received.
 */
export function resolvePageCacheMaxBackgroundRefreshes(value: unknown): number {
  return resolveConfigInteger("pageCache.maxBackgroundRefreshes", value, {
    min: 1,
    unit: "refreshes",
    fallback: DEFAULT_PAGE_CACHE_MAX_BACKGROUND_REFRESHES,
  });
}

/** Milliseconds between two logged page-cache backend failures. */
export const DEFAULT_PAGE_CACHE_FAILURE_LOG_INTERVAL_MS = 60_000;

/**
 * Validate a `pageCache.failureLogInterval` value (milliseconds, a positive integer) and fall back
 * to {@link DEFAULT_PAGE_CACHE_FAILURE_LOG_INTERVAL_MS}.
 *
 * @throws TypeError naming the key and the value received.
 */
export function resolvePageCacheFailureLogInterval(value: unknown): number {
  return resolveConfigInteger("pageCache.failureLogInterval", value, {
    min: 1,
    unit: "milliseconds",
    fallback: DEFAULT_PAGE_CACHE_FAILURE_LOG_INTERVAL_MS,
  });
}

let cached: number | undefined;
let cachedFailureLogInterval: number | undefined;
let cachedMaxBackgroundRefreshes: number | undefined;

/** Read `pageCache.renderWaitTimeout` once per process; later calls return the first result. */
export function readPageCacheRenderWaitTimeout(): number {
  cached ??= resolvePageCacheRenderWaitTimeout(config.get("pageCache.renderWaitTimeout"));

  return cached;
}

/** Read `pageCache.maxBackgroundRefreshes` once per process; later calls return the first result. */
export function readPageCacheMaxBackgroundRefreshes(): number {
  cachedMaxBackgroundRefreshes ??= resolvePageCacheMaxBackgroundRefreshes(
    config.get("pageCache.maxBackgroundRefreshes"),
  );

  return cachedMaxBackgroundRefreshes;
}

/** Read `pageCache.failureLogInterval` once per process; later calls return the first result. */
export function readPageCacheFailureLogInterval(): number {
  cachedFailureLogInterval ??= resolvePageCacheFailureLogInterval(
    config.get("pageCache.failureLogInterval"),
  );

  return cachedFailureLogInterval;
}

/** Test-only: forget the cached value so the next read parses the config again. */
export function resetPageCacheConfigForTests(): void {
  cached = undefined;
  cachedMaxBackgroundRefreshes = undefined;
  cachedFailureLogInterval = undefined;
}

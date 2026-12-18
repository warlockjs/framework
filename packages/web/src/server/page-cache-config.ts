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
 * Validated, and read once per process, the first time it is used.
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

let cached: number | undefined;

/** Read `pageCache.renderWaitTimeout` once per process; later calls return the first result. */
export function readPageCacheRenderWaitTimeout(): number {
  cached ??= resolvePageCacheRenderWaitTimeout(config.key("pageCache.renderWaitTimeout"));

  return cached;
}

/** Test-only: forget the cached value so the next read parses the config again. */
export function resetPageCacheConfigForTests(): void {
  cached = undefined;
}

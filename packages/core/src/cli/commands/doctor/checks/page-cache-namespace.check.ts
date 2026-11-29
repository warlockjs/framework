import type { DoctorCheck } from "../check.types";
import { warnOnError } from "./config-values";

/** The slot `@warlock.js/web` records its page cache boot check in (`page-cache-boot-check.ts`). */
const PAGE_CACHE_BOOT_SLOT = Symbol.for("warlock.web.pageCacheBoot");

type PageCacheBootState = {
  serverCacheRoutes: number;
  problem: string | undefined;
};

/**
 * Warns when a page route opts into the server page cache (`cache.serverCache`)
 * but the default cache driver is shared (redis, pg, file) and no stable page
 * cache namespace resolves. In that state every page lookup serves uncached and
 * `invalidatePageCache()` evicts nothing.
 *
 * The web connector decides this while it boots its routes, which the doctor
 * boot pass runs, and leaves the verdict on a `globalThis` slot — core cannot
 * import the web package. Silent when web is not in use or no route uses
 * `serverCache`.
 */
export const pageCacheNamespaceCheck: DoctorCheck = warnOnError({
  name: "page-cache",
  run: () => {
    const state = (globalThis as Record<symbol, unknown>)[PAGE_CACHE_BOOT_SLOT] as
      | PageCacheBootState
      | undefined;

    if (state === undefined || state.serverCacheRoutes === 0) return undefined;

    if (state.problem === undefined) {
      return {
        name: "page-cache",
        status: "ok",
        detail: `${state.serverCacheRoutes} page route(s) use the server page cache with a stable namespace`,
      };
    }

    return {
      name: "page-cache",
      status: "warn",
      detail:
        "pages use serverCache, but the shared cache driver has no page cache namespace — lookups " +
        'serve uncached and invalidatePageCache() evicts nothing. Set "pageCache.namespace" ' +
        "(src/config/pageCache.ts) or PAGE_CACHE_NAMESPACE.",
    };
  },
});

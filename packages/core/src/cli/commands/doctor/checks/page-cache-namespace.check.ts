import type { DoctorCheck } from "../check.types";
import { warnOnError } from "./config-values";

/**
 * The slot `@warlock.js/web` records its page cache boot check in
 * (`packages/web/src/server/page-cache-boot-check.ts`). Core never imports
 * web, so the two packages share only this registry symbol and the two
 * fields below; anything else in the slot is ignored.
 */
const PAGE_CACHE_BOOT_SLOT = Symbol.for("warlock.web.pageCacheBoot");

/** The part of web's boot state this check reads. */
type PageCacheBootState = {
  /** Page routes registered with `cache.serverCache: true`. */
  serverCacheRoutes: number;
  /** Why the page cache namespace does not resolve, when it does not. */
  problem: string | undefined;
};

/** Reads web's verdict, or `undefined` when web never booted (or wrote another shape). */
function readPageCacheBootState(): PageCacheBootState | undefined {
  const state: unknown = (globalThis as Record<symbol, unknown>)[PAGE_CACHE_BOOT_SLOT];

  if (typeof state !== "object" || state === null) return undefined;

  const { serverCacheRoutes, problem } = state as Record<string, unknown>;

  if (typeof serverCacheRoutes !== "number") return undefined;

  return {
    serverCacheRoutes,
    problem: typeof problem === "string" && problem !== "" ? problem : undefined,
  };
}

/**
 * Warns when a page route opts into the server page cache (`cache.serverCache`)
 * but the default cache driver is shared (redis, pg, file) and no stable page
 * cache namespace resolves. In that state every page lookup serves uncached and
 * `invalidatePageCache()` evicts nothing.
 *
 * The web connector decides this while it boots its routes, which the doctor
 * boot pass runs, and leaves the verdict on a `globalThis` slot — core cannot
 * import the web package. Silent when web is not in use or no route uses
 * `serverCache`. Reads the slot only: it opens no cache connection.
 */
export const pageCacheNamespaceCheck: DoctorCheck = warnOnError({
  name: "page-cache",
  run: () => {
    const state = readPageCacheBootState();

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
        "pages use serverCache, but no page cache namespace resolves for the shared cache driver: lookups " +
        'serve uncached and invalidatePageCache() evicts nothing. Set "pageCache.namespace" ' +
        "(src/config/pageCache.ts) or PAGE_CACHE_NAMESPACE.",
    };
  },
});

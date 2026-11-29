/**
 * Boot-time check that a `serverCache` page route can actually use the page
 * cache.
 *
 * On a shared backend (redis/pg/file) the page cache needs a stable deployment
 * namespace (`page-cache-deployment.ts`). Without one every lookup serves
 * uncached and `invalidatePageCache()` has nothing to evict — silently, since
 * those paths swallow the error per request. This check surfaces it ONCE, at
 * boot, as a `[warlock:web]` error log. It never throws: an app that already
 * runs in this state must keep booting after an upgrade.
 *
 * It reads config only (`cache.default`, its `globalPrefix`, `pageCache.namespace`):
 * no driver is built and no cache connection is opened.
 *
 * The state lives on `globalThis` for the same reason `page-cache-store-driver.ts`
 * does: dev runs the route installers in Vite's SSR module graph and the
 * connector in Node's. `warlock doctor` reads the verdict from the same slot
 * (core cannot import this package).
 */
import { config } from "@warlock.js/core";

import { resolvePageCacheDeployment } from "./page-cache-deployment";
import type { PageCacheOptIn } from "../routing/route-identity";

/** What the boot check observed; read by `warlock doctor`. */
export type PageCacheBootState = {
  /** Page routes registered with `cache.serverCache: true`. */
  serverCacheRoutes: number;
  /** The reason the namespace does not resolve, when it does not. */
  problem: string | undefined;
  /** Whether the boot error was already logged. */
  logged: boolean;
};

const PAGE_CACHE_BOOT_SLOT = Symbol.for("warlock.web.pageCacheBoot");

type PageCacheBootHost = typeof globalThis & {
  [PAGE_CACHE_BOOT_SLOT]?: PageCacheBootState;
};

function bootState(): PageCacheBootState {
  const host = globalThis as PageCacheBootHost;

  return (host[PAGE_CACHE_BOOT_SLOT] ??= {
    serverCacheRoutes: 0,
    problem: undefined,
    logged: false,
  });
}

/** Called by the page route installers for every page they register. */
export function notePageCacheRoute(cache: PageCacheOptIn | undefined): void {
  if (cache?.serverCache === true) bootState().serverCacheRoutes += 1;
}

/**
 * Why the page cache namespace does not resolve for the app's default cache
 * driver, or `undefined` when it does (or no driver is configured).
 */
export function findPageCacheNamespaceProblem(): string | undefined {
  const driverName = config.key<unknown>("cache.default");

  if (typeof driverName !== "string" || driverName === "") return undefined;

  const globalPrefix = config.key<{ globalPrefix?: unknown } | undefined>(
    `cache.options.${driverName}`,
  )?.globalPrefix;

  try {
    resolvePageCacheDeployment(driverName, globalPrefix);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  return undefined;
}

/**
 * Logs one `[warlock:web]` error when a registered route uses `serverCache`
 * and the namespace does not resolve. Never throws.
 */
export function reportPageCacheNamespaceAtBoot(): void {
  const state = bootState();

  state.problem = undefined;

  if (state.serverCacheRoutes === 0) return;

  state.problem = findPageCacheNamespaceProblem();

  if (state.problem === undefined || state.logged) return;

  state.logged = true;
  console.error(
    `${state.problem} Until it is set, page lookups serve uncached and invalidatePageCache() ` +
      'evicts nothing. Set "pageCache.namespace" in src/config/pageCache.ts or the ' +
      "PAGE_CACHE_NAMESPACE environment variable.",
  );
}

/** What `warlock doctor` reads: the boot check's current verdict. */
export function readPageCacheBootState(): Readonly<PageCacheBootState> {
  return bootState();
}

/** Test seam: forget the recorded routes, verdict and the logged flag. */
export function resetPageCacheBootCheckForTests(): void {
  (globalThis as PageCacheBootHost)[PAGE_CACHE_BOOT_SLOT] = undefined;
}

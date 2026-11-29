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
 * It reads config only (`cache.default`, that driver's class and
 * `globalPrefix`, `pageCache.namespace`): no driver is built and no cache
 * connection is opened.
 *
 * The state lives on `globalThis` for the same reason `page-cache-store-driver.ts`
 * does: dev runs the route installers in Vite's SSR module graph and the
 * connector in Node's. `warlock doctor` reads the verdict from the same slot
 * (core cannot import this package), so the slot's `serverCacheRoutes` and
 * `problem` fields are a contract with core's `page-cache` doctor check.
 */
import { config } from "@warlock.js/core";

import { resolvePageCacheDeployment } from "./page-cache-deployment";
import { isInProcessCacheDriver, loadPageCacheDriver } from "./page-cache-driver";
import type { PageCacheOptIn } from "../routing/route-identity";

/** What the boot check observed; read by `warlock doctor`. */
export type PageCacheBootState = {
  /** How many registered page routes use `cache.serverCache: true`. */
  serverCacheRoutes: number;
  /** The reason the namespace does not resolve, when it does not. */
  problem: string | undefined;
  /** Whether the boot error was already logged. */
  logged: boolean;
  /** The route names behind `serverCacheRoutes`, so a dev reinstall never counts a page twice. */
  routes: Set<string>;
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
    routes: new Set(),
  });
}

/**
 * Called by the page route installers for every page they register, with the
 * route's name. A page reinstalled in dev without `serverCache` is dropped.
 */
export function notePageCacheRoute(routeName: string, cache: PageCacheOptIn | undefined): void {
  const state = bootState();

  if (cache?.serverCache === true) state.routes.add(routeName);
  else state.routes.delete(routeName);

  state.serverCacheRoutes = state.routes.size;
}

/**
 * Whether the driver class registered as `driverName` keeps entries in this
 * process's heap. The page cache decides by the running driver's `name`; at
 * boot no driver exists yet, so the configured class is compared with the
 * in-process drivers `@warlock.js/cache` ships (and their subclasses). Falls
 * back to the registration name when the class is not available.
 */
async function isInProcessDriverClass(driverName: string): Promise<boolean> {
  const driverClass = config.key<unknown>(`cache.drivers.${driverName}`);

  if (typeof driverClass !== "function") return isInProcessCacheDriver(driverName);

  let cacheModule: Awaited<ReturnType<typeof loadPageCacheDriver>>;

  try {
    cacheModule = await loadPageCacheDriver();
  } catch {
    return isInProcessCacheDriver(driverName);
  }

  return [cacheModule.MemoryCacheDriver, cacheModule.LRUMemoryCacheDriver].some(
    (inProcess) => driverClass === inProcess || driverClass.prototype instanceof inProcess,
  );
}

/**
 * Why the page cache namespace does not resolve for the app's default cache
 * driver, or `undefined` when it does (or no driver is configured).
 */
export async function findPageCacheNamespaceProblem(): Promise<string | undefined> {
  // `config.key` answers an unset key with `null`.
  const driverName = config.key<unknown>("cache.default");

  if (typeof driverName !== "string" || driverName === "") return undefined;

  const globalPrefix = config.key<{ globalPrefix?: unknown } | null | undefined>(
    `cache.options.${driverName}`,
  )?.globalPrefix;

  // `resolvePageCacheDeployment` decides "in-process" by driver name, the
  // running driver's own `name` at request time.
  const effectiveName = (await isInProcessDriverClass(driverName)) ? "memory" : driverName;

  try {
    resolvePageCacheDeployment(effectiveName, globalPrefix);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  return undefined;
}

/**
 * Logs one `[warlock:web]` error when a registered route uses `serverCache`
 * and the namespace does not resolve. Never throws.
 */
export async function reportPageCacheNamespaceAtBoot(): Promise<void> {
  const state = bootState();

  state.problem = undefined;

  if (state.serverCacheRoutes === 0) return;

  try {
    state.problem = await findPageCacheNamespaceProblem();
  } catch {
    // A diagnostic must never fail a boot; the request path reports its own errors.
    return;
  }

  if (state.problem === undefined || state.logged) return;

  state.logged = true;

  const reason = state.problem.replace(/^\[warlock:web\]\s*/, "");

  console.error(
    `[warlock:web] ${reason} Until then, page lookups serve uncached and ` +
      "invalidatePageCache() evicts nothing.",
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

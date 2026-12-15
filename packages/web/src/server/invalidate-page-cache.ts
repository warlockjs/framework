import { broadcastSocketEvent } from "@warlock.js/core";
import { PAGE_INVALIDATED_EVENT } from "../live-page-data";
import {
  InvalidPageCacheNamespaceError,
  PageCacheNamespaceRequiredError,
} from "./page-cache-deployment";
import { reportPageCacheFailure } from "./page-route-handler/store-page-cache-after-render";
import { namespacePageCacheTags } from "./page-cache-namespace";
import { withPageCacheInvalidation } from "./page-cache-store";
import { resolvePageCacheStoreDriver } from "./page-cache-store-driver";

/**
 * Evicts every server-side page cache entry stored under any of `tags` —
 * the public API for `config.cache.tags`'s invalidation half
 * (`../routing/route-identity.ts`'s {@link PageCacheOptIn}).
 *
 * Request-independent: the page cache's entries and tag index live under a
 * fixed namespace on its own driver instance (`page-cache-store-driver.ts`),
 * never the app's request-scoped `globalPrefix` — so a POST with a different
 * Origin than the GET that stored the page, or a queue job/CLI with no
 * request in scope at all, reaches the same entries.
 *
 * Cluster reach depends entirely on the configured `@warlock.js/cache`
 * driver: a shared driver (redis/pg) removes the entry for every worker on
 * their next read, since they already share the one external store. An
 * in-process driver (memory/LRU/memory-extended) only affects the calling
 * worker's own heap — see `page-cache-driver.ts`'s one-time startup warning.
 * With no resolvable page cache namespace (a shared driver and no
 * `pageCache.namespace`) no entry can have been stored under this
 * deployment, so eviction is a no-op: it is reported once a minute and
 * returns normally instead of failing the caller's request after its own
 * write committed. Any other failure (backend down) still propagates.
 * After eviction, broadcasts to live pages through core's socket connector.
 * Multiple processes require both a shared cache driver and socket.adapter.
 * A job must boot that connector (with the same adapter) to publish pushes.
 */
export async function invalidatePageCache(tags: string[]): Promise<void> {
  if (tags.length === 0) return;

  await withPageCacheInvalidation(async () => {
    let store: Awaited<ReturnType<typeof resolvePageCacheStoreDriver>> | undefined;

    try {
      store = await resolvePageCacheStoreDriver();
    } catch (error) {
      if (
        !(error instanceof PageCacheNamespaceRequiredError) &&
        !(error instanceof InvalidPageCacheNamespaceError)
      ) {
        throw error;
      }

      reportPageCacheFailure("invalidate", error);
    }

    if (store !== undefined) {
      await store.driver.tags(namespacePageCacheTags(store.namespace, tags)).invalidate();
    }
  });

  broadcastSocketEvent(PAGE_INVALIDATED_EVENT, { tags: [...new Set(tags)] });
}

import { requestContext, Response } from "@warlock.js/core";
import { parse } from "devalue";
import { publicLayoutScope, type LayoutDataDefinition } from "../layout-data";
import { LIVE_PAGE_REQUEST_HEADER } from "../live-page-data";
import { isDeferred } from "../loaders/defer";
import { isPageRedirectSignal } from "../session/page-redirect-signal";
import { resolveAuthCookieName } from "./auth-cookie-name";
import type { PipelineLoaderContext } from "./execute-page-request.types";
import { hasCookieRequiringPageCacheBypass } from "./page-cache-cookie-bypass";
import { namespacePageCacheKey, namespacePageCacheTags } from "./page-cache-namespace";
import { resolvePageCacheStoreDriver, type PageCacheStore } from "./page-cache-store-driver";
import { assertPageDataSerializable } from "./page-data-serialization-error";
import { reportPageCacheFailure } from "./page-route-handler/store-page-cache-after-render";
import { prerenderWorker } from "./prerender-store";
import { isLoaderShortCircuit } from "./settle-page-response";

/** Reads a configured data source from the persistent page-cache namespace, when eligible. */
export async function readLayoutData(
  { cache, read }: LayoutDataDefinition,
  context: PipelineLoaderContext,
): Promise<unknown> {
  context.signal.throwIfAborted();
  const scope = publicLayoutScope(context);
  let cached: { store: PageCacheStore; key: string } | undefined;

  if (cache && scope.host && scope.locale && canCacheLayoutData(context)) {
    try {
      const store = await resolvePageCacheStoreDriver();
      const key = namespacePageCacheKey(
        store.namespace,
        `layout.${encodeURIComponent(JSON.stringify([cache.key, scope]))}`,
      );
      context.signal.throwIfAborted();
      const value = await store.driver.get(key);

      if (typeof value === "string" && canCacheLayoutData(context)) {
        context.signal.throwIfAborted();
        return parse(value);
      }

      cached = { store, key };
    } catch (error) {
      context.signal.throwIfAborted();
      reportPageCacheFailure("lookup", error);
    }
  }

  context.signal.throwIfAborted();
  const wire = await requestContext.run(requestContext.buildStore(), async () => {
    // The callback's ambient request and response helpers see an empty store.
    try {
      const value = await read(scope);

      if (value instanceof Response || isLoaderShortCircuit(value) || isDeferred(value)) {
        throw new TypeError(
          "defineLayoutData callbacks must return data. Use layout middleware for request handling.",
        );
      }

      return assertPageDataSerializable(value, "layout", context.route.path);
    } catch (error) {
      if (!isPageRedirectSignal(error)) throw error;
      throw new TypeError(
        "defineLayoutData callbacks must return data. Use layout middleware to redirect.",
        { cause: error },
      );
    }
  });

  context.signal.throwIfAborted();
  if (cache && cached && canCacheLayoutData(context)) {
    try {
      const { driver, namespace } = cached.store;
      await driver
        .tags(namespacePageCacheTags(namespace, [...cache.tags]))
        .set(cached.key, wire, cache.ttl);
    } catch (error) {
      reportPageCacheFailure("store", error);
    }
  }

  context.signal.throwIfAborted();
  return parse(wire);
}

function canCacheLayoutData({ request, session }: PipelineLoaderContext): boolean {
  const { locals } = request;

  return (
    request.method === "GET" &&
    !prerenderWorker() &&
    session?.user == null &&
    session?.model == null &&
    locals.authDerived !== true &&
    (!("user" in locals) || locals.user == null) &&
    request.header("authorization") == null &&
    request.cookies[resolveAuthCookieName()] === undefined &&
    !hasCookieRequiringPageCacheBypass(request) &&
    request.header(LIVE_PAGE_REQUEST_HEADER) !== "1"
  );
}
